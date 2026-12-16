import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, one } from '../db.js';
import { createSession, revokeSession, revokeUserSessions, requireAuth, audit } from '../middleware/auth.js';
import { loginLimiter, registerLimiter, accountLock, passwordProblem } from '../security.js';

const r = Router();

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, points: u.points });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

r.post('/register', registerLimiter, async (req, res, next) => {
  try {
    const { name, email, password, phone } = req.body || {};
    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim() || !email.trim()) {
      return res.status(400).json({ error: 'Name, email and password are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL.test(cleanEmail) || cleanEmail.length > 190) return res.status(400).json({ error: 'Please enter a valid email address.' });
    const problem = passwordProblem(password, cleanEmail);
    if (problem) return res.status(400).json({ error: problem });
    const exists = await one('SELECT id FROM users WHERE email = ?', [cleanEmail]);
    if (exists) return res.status(409).json({ error: 'We could not create an account with these details. If you already have an account, please sign in.' });
    const hash = await bcrypt.hash(password, 10);
    const result = await q('INSERT INTO users (name, email, phone, password_hash) VALUES (?,?,?,?)',
      [name.trim().slice(0, 120), cleanEmail, typeof phone === 'string' && phone.trim() ? phone.trim().slice(0, 20) : null, hash]);
    const user = await one('SELECT * FROM users WHERE id = ?', [result.insertId]);
    // Guest orders are NOT attached by email: nobody has proved they own that address yet.
    // Guests keep tracking their orders with the order number and phone number.
    audit(req, 'account.created', null, user.id);
    res.status(201).json({ token: await createSession(req, user), user: publicUser(user) });
  } catch (e) { next(e); }
});

r.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (accountLock.isLocked(cleanEmail)) {
      audit(req, 'login.blocked', `account locked: ${cleanEmail.slice(0, 190)}`);
      return res.status(429).json({ error: 'Too many wrong passwords for this account. Please wait 15 minutes and try again.' });
    }
    const user = await one('SELECT * FROM users WHERE email = ?', [cleanEmail]);
    const ok = await bcrypt.compare(String(password || ''), user?.password_hash || DUMMY_HASH);
    if (!user || !ok) {
      if (user) accountLock.fail(cleanEmail);
      audit(req, 'login.failed', user ? 'wrong password' : `unknown email: ${cleanEmail.slice(0, 190)}`, user?.id ?? null);
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    accountLock.clear(cleanEmail);
    audit(req, user.role === 'admin' ? 'login.admin' : 'login.success', null, user.id);
    res.json({ token: await createSession(req, user), user: publicUser(user) });
  } catch (e) { next(e); }
});

r.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(401).json({ error: 'Account not found.' });
    res.json({ user: publicUser(user) });
  } catch (e) { next(e); }
});

r.put('/me', requireAuth, async (req, res, next) => {
  try {
    const { name, phone } = req.body || {};
    const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
    await q('UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone) WHERE id = ?', [str(name, 120), str(phone, 20), req.user.id]);
    const user = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
    res.json({ user: publicUser(user) });
  } catch (e) { next(e); }
});

// Signed-in users can change their password (needs the current one).
r.put('/password', requireAuth, loginLimiter, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const user = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
    if (!user || !(await bcrypt.compare(String(currentPassword || ''), user.password_hash))) {
      return res.status(400).json({ error: 'Your current password is incorrect.' });
    }
    const problem = passwordProblem(newPassword, user.email);
    if (problem) return res.status(400).json({ error: problem });
    await q('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(newPassword, 10), user.id]);
    // A changed password signs out every other device, in case the old one was stolen.
    const ended = await revokeUserSessions(user.id, req.user.sid);
    audit(req, 'password.changed', `${ended} other session(s) signed out`);
    res.json({ ok: true, otherSessionsEnded: ended });
  } catch (e) { next(e); }
});

/** Signs out this device: the token stops working on the server, not just in the browser. */
r.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await revokeSession(req.user.sid);
    audit(req, 'logout');
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/** Signs out every device, e.g. after using a shared computer or losing a phone. */
r.post('/logout-all', requireAuth, async (req, res, next) => {
  try {
    const ended = await revokeUserSessions(req.user.id);
    audit(req, 'logout.all', `${ended} session(s) signed out`);
    res.json({ ok: true, sessionsEnded: ended });
  } catch (e) { next(e); }
});

export default r;
