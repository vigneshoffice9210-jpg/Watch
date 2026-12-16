// Authentication: who is calling. Every token names a session row in the database, so
//  - signing out, changing a password or an admin removing access takes effect immediately;
//  - the user's role and existence are read from the database on every request, never trusted from the token.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { q, one } from '../db.js';

// A missing, short or example secret would let anyone forge tokens, so the server refuses to start without a proper one.
const KNOWN_DEFAULTS = new Set(['change-me-to-a-long-random-string', 'dev-secret-change-me']);
const SECRET = process.env.JWT_SECRET || '';
if (SECRET.length < 32 || KNOWN_DEFAULTS.has(SECRET)) {
  throw new Error(
    'JWT_SECRET in server/.env is missing, too short or still the example value. Set it to a long random string, e.g.\n' +
    '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"',
  );
}

/** Session lifetimes. Admin sessions are short and end after 2 hours without activity. */
const POLICY = {
  customer: { absoluteHours: 24 * 7, idleMinutes: null },
  admin: { absoluteHours: 12, idleMinutes: 120 },
};
const TOUCH_EVERY_MS = 5 * 60 * 1000; // how often last-seen is written, to keep requests cheap

const clientIp = (req) => String(req.ip || '').slice(0, 45) || null;

/** Records a security event (sign-ins, admin changes). Never breaks the request if logging fails. */
export async function audit(req, event, detail = null, userId = req.user?.id ?? null) {
  try {
    await q('INSERT INTO audit_log (user_id, event, detail, ip) VALUES (?,?,?,?)',
      [userId, event, detail ? String(detail).slice(0, 500) : null, clientIp(req)]);
  } catch (e) {
    console.error('Audit log write failed:', e.code || e.message);
  }
}

/** Starts a session for the user and returns its token. */
export async function createSession(req, user) {
  const sid = crypto.randomBytes(32).toString('base64url'); // 43 chars
  const policy = POLICY[user.role] || POLICY.customer;
  await q(`INSERT INTO sessions (id, user_id, last_seen_at, expires_at, ip, user_agent)
    VALUES (?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR), ?, ?)`,
  [sid, user.id, policy.absoluteHours, clientIp(req), String(req.get('user-agent') || '').slice(0, 255) || null]);
  return jwt.sign({ sid }, SECRET, { algorithm: 'HS256', subject: String(user.id), expiresIn: `${policy.absoluteHours}h` });
}

export async function revokeSession(sid) {
  await q('UPDATE sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL', [sid]);
}

/** Ends every session of a user, optionally keeping one (the device making the change). */
export async function revokeUserSessions(userId, exceptSid = null) {
  const r = await q('UPDATE sessions SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL AND id <> ?', [userId, exceptSid || '']);
  return r.affectedRows;
}

/** Deletes sessions that ended more than 30 days ago and audit entries older than a year. */
export async function pruneAuthData() {
  await q('DELETE FROM sessions WHERE expires_at < DATE_SUB(NOW(), INTERVAL 30 DAY) OR revoked_at < DATE_SUB(NOW(), INTERVAL 30 DAY)');
  await q('DELETE FROM audit_log WHERE created_at < DATE_SUB(NOW(), INTERVAL 365 DAY)');
}

async function readUser(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return null;
  let claims;
  try { claims = jwt.verify(token, SECRET, { algorithms: ['HS256'] }); } catch { return null; }
  if (typeof claims.sid !== 'string' || claims.sid.length !== 43) return null;

  const row = await one(`SELECT s.id AS sid, s.user_id, TIMESTAMPDIFF(SECOND, s.last_seen_at, NOW()) AS idle_seconds,
      u.id, u.name, u.email, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > NOW()`, [claims.sid]);
  if (!row || String(row.user_id) !== claims.sub) return null;

  const idleLimit = POLICY[row.role]?.idleMinutes;
  if (idleLimit && row.idle_seconds > idleLimit * 60) {
    await revokeSession(row.sid);
    return null;
  }
  if (row.idle_seconds * 1000 > TOUCH_EVERY_MS) {
    q('UPDATE sessions SET last_seen_at = NOW() WHERE id = ?', [row.sid]).catch(() => {});
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, sid: row.sid };
}

const guard = (mode) => async (req, res, next) => {
  try {
    req.user = await readUser(req);
  } catch (e) { return next(e); }
  if (mode === 'optional') return next();
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (mode === 'admin') {
    if (req.user.role !== 'admin') {
      audit(req, 'admin.denied', `${req.method} ${req.originalUrl}`);
      return res.status(403).json({ error: 'Admin access required.' });
    }
    // Every admin change is recorded with who made it and the result.
    if (req.method !== 'GET') {
      res.on('finish', () => audit(req, 'admin.action', `${req.method} ${req.originalUrl.split('?')[0]} → ${res.statusCode}`));
    }
  }
  next();
};

/** Attaches req.user when a valid session is present, never rejects. */
export const optionalAuth = guard('optional');
export const requireAuth = guard('user');
export const requireAdmin = guard('admin');
