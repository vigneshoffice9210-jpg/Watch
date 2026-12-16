// Security middleware: headers, rate limits, upload checks and password rules.
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs/promises';
import path from 'node:path';

/* ---------------- Headers ---------------- */

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://checkout.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      mediaSrc: ["'self'", 'blob:'],
      connectSrc: ["'self'", 'https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
      frameSrc: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
      formAction: ["'self'", 'https://api.razorpay.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  // Razorpay opens bank / UPI pages in pop-ups that report back to the checkout.
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  // The dev site (port 5173) and API (port 5000) are the same site, so images still load.
  crossOriginResourcePolicy: { policy: 'same-site' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
});

export function permissionsPolicy(_req, res, next) {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), interest-cohort=()');
  next();
}

/** Uploaded files are shown as images only: they can never run script, even when opened directly. */
export function uploadHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
  next();
}

/* ---------------- Rate limits ---------------- */

const limiter = (windowMinutes, limit, message, extra = {}) => rateLimit({
  windowMs: windowMinutes * 60 * 1000,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: message },
  ...extra,
});

/** Wrong sign-in attempts per IP address. Successful sign-ins do not count. */
export const loginLimiter = limiter(15, 20, 'Too many sign-in attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true });
export const registerLimiter = limiter(60, 10, 'Too many accounts created from this network. Please try again later.');
/** Public forms: orders, partner requests, community posts, reviews, likes, drop alerts. */
// Counted per IP and per form, so liking posts never blocks checkout.
export const formLimiter = limiter(15, 30, 'Too many requests. Please wait a few minutes and try again.', {
  keyGenerator: (req) => `${req.ip}|${req.method} ${req.baseUrl}${req.route?.path || req.path}`,
});

/** Locks one account for 15 minutes after 5 wrong passwords, whichever IP they come from. */
const failures = new Map(); // email -> { count, until }
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60 * 1000;

export const accountLock = {
  isLocked(email) {
    const f = failures.get(email);
    if (!f) return false;
    if (f.until && f.until > Date.now()) return true;
    if (f.until) failures.delete(email);
    return false;
  },
  fail(email) {
    const f = failures.get(email) || { count: 0, until: 0 };
    f.count += 1;
    if (f.count >= LOCK_AFTER) { f.until = Date.now() + LOCK_MS; f.count = 0; }
    failures.set(email, f);
    if (failures.size > 10_000) failures.delete(failures.keys().next().value);
  },
  clear(email) { failures.delete(email); },
};

/* ---------------- Uploads ---------------- */

// Magic bytes for each format. The extension and declared MIME type were already matched in upload.js;
// here the content itself must be that format.
const signatures = {
  '.png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.gif': (b) => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')),
  '.webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

// SVG is XML that browsers can run as a page, so only plain drawings are accepted.
const SVG_FORBIDDEN = [
  [/<script\b/i, 'scripts'],
  [/\son[a-z]+\s*=/i, 'event handlers (onload, onclick…)'],
  [/javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i, 'script links'],
  [/<foreignObject\b|<iframe\b|<embed\b|<object\b|<html\b|<body\b/i, 'embedded HTML'],
  [/<!DOCTYPE|<!ENTITY/i, 'DOCTYPE or entity declarations'],
  [/(?:xlink:)?href\s*=\s*["']\s*(?!#|data:image\/(?:png|jpe?g|gif|webp);)/i, 'links to other files or sites'],
  [/@import|url\(\s*["']?\s*(?!#|data:image\/)/i, 'external stylesheets or images'],
  [/&#/, 'encoded characters (often used to hide scripts)'],
];

function svgProblem(buf) {
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return 'it is not an SVG image';
  const hit = SVG_FORBIDDEN.find(([re]) => re.test(text));
  return hit ? `it contains ${hit[1]}` : null;
}

const uploadedFiles = (req) => [req.file, ...(Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat())].filter(Boolean);
const removeFiles = (files) => Promise.all(files.map((f) => fs.unlink(f.path).catch(() => {})));

/**
 * Checks that each uploaded file's content really is the image its name and type say, and that SVGs
 * hold no active content. If the request fails for any reason (this check or a later one, such as a
 * missing caption), the uploaded files are deleted so nothing is left on disk.
 */
export async function verifyUploads(req, res, next) {
  const files = uploadedFiles(req);
  if (!files.length) return next();
  res.on('finish', () => { if (res.statusCode >= 400) removeFiles(files); });
  try {
    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!file.size) return res.status(400).json({ error: 'That file is empty. Please choose an image.' });
      if (ext === '.svg') {
        const problem = svgProblem(await fs.readFile(file.path));
        if (problem) return res.status(400).json({ error: `That SVG cannot be used because ${problem}. Export it as a plain SVG or a PNG and try again.` });
        continue;
      }
      const handle = await fs.open(file.path, 'r');
      const head = Buffer.alloc(16);
      await handle.read(head, 0, 16, 0);
      await handle.close();
      if (!signatures[ext]?.(head)) {
        return res.status(400).json({ error: 'That file is not a valid image. Please upload a JPG, PNG, WebP or GIF image.' });
      }
    }
    next();
  } catch (e) { next(e); }
}

/* ---------------- Passwords ---------------- */

const COMMON = new Set([
  'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop',
  'iloveyou', 'admin123', 'admin@123', 'welcome1', 'welcome123', 'abc12345', 'letmein1', '11111111', '00000000',
  'india123', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'football', 'baseball', 'sunshine', 'princess', 'superman',
]);

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password, email = '') {
  const p = String(password || '');
  if (p.length < 8) return 'Password must be at least 8 characters.';
  if (Buffer.byteLength(p) > 72) return 'Password must be at most 72 characters.';
  if (COMMON.has(p.toLowerCase())) return 'That password is too common. Please choose another.';
  if (/^(.)\1+$/.test(p)) return 'Please choose a password that is not one repeated character.';
  if (email && p.toLowerCase() === String(email).toLowerCase()) return 'Your password cannot be your email address.';
  return null;
}

/** Forms a real visitor sends once or twice: partner requests, community posts, reviews, drop alerts. */
export const submitLimiter = limiter(60, 10, 'You have sent this form several times already. Please try again in an hour.', {
  keyGenerator: (req) => `${req.ip}|${req.method} ${req.baseUrl}${req.route?.path || req.path}`,
});
