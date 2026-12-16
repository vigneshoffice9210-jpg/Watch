import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Each allowed extension and the MIME types a browser may declare for it. Both must match,
// and the file's actual bytes are checked afterwards (verifyUploads in security.js).
export const MIME_BY_EXT = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg', 'image/pjpeg'],
  '.jpeg': ['image/jpeg', 'image/pjpeg'],
  '.webp': ['image/webp'],
  '.gif': ['image/gif'],
  '.svg': ['image/svg+xml'],
};
const RASTER = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];

function makeUpload(allowedExts) {
  const allowed = new Set(allowedExts);
  return multer({
    storage: multer.diskStorage({
      destination: UPLOAD_DIR,
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
      },
    }),
    limits: { fileSize: 8 * 1024 * 1024, files: 10, fields: 40 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const mime = String(file.mimetype || '').toLowerCase();
      if (!allowed.has(ext)) return cb(new Error(`Only image files are allowed (${allowedExts.join(', ')}).`));
      if (!MIME_BY_EXT[ext].includes(mime)) return cb(new Error(`Only image files are allowed: the file type (${mime.slice(0, 60) || 'unknown'}) does not match ${ext}.`));
      cb(null, true);
    },
  });
}

/** Public uploads (community photos): photos only. SVG can carry script, so it is never accepted here. */
export const upload = makeUpload(RASTER);
/** Admin uploads (product art, banners) may also be SVG. Uploads are served with a sandboxing CSP. */
export const adminUpload = makeUpload([...RASTER, '.svg']);

export const fileUrl = (file) => (file ? `/uploads/${file.filename}` : null);
