import type { FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { db, now } from '../db.js';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  hashPassword,
  identify,
  requireUser,
  setSessionCookie,
  userCount,
  verifyPassword,
} from '../auth.js';
import { newTotpSecret, otpauthUrl, verifyTotp } from '../totp.js';

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  totp_secret: string | null;
  totp_enabled: number;
}

// Simple in-memory throttle: 10 failed logins per IP per 15 minutes.
const failures = new Map<string, { n: number; until: number }>();
function throttled(ip: string) {
  const f = failures.get(ip);
  return !!f && f.n >= 10 && f.until > now();
}
function fail(ip: string) {
  const f = failures.get(ip);
  if (!f || f.until < now()) failures.set(ip, { n: 1, until: now() + 15 * 60_000 });
  else f.n++;
}

export default async function authRoutes(app: FastifyInstance) {
  app.get('/api/v1/auth/state', async (req) => {
    const p = identify(req);
    const user =
      p?.kind === 'user'
        ? (db.prepare('SELECT id, username, role, totp_enabled FROM users WHERE id = ?').get(p.id) as
            | { id: number; username: string; role: string; totp_enabled: number }
            | undefined)
        : undefined;
    return {
      needsSetup: userCount() === 0,
      user: user ? { id: user.id, username: user.username, role: user.role, totpEnabled: !!user.totp_enabled } : null,
    };
  });

  app.post<{ Body: { username: string; password: string } }>('/api/v1/auth/setup', async (req, reply) => {
    if (userCount() > 0) return reply.code(409).send({ error: 'conflict', message: 'Setup is already done.' });
    const { username, password } = req.body ?? ({} as never);
    if (!username?.trim() || !password || password.length < 8)
      return reply.code(400).send({ error: 'invalid', message: 'Pick a username and a password of at least 8 characters.' });
    const r = db
      .prepare('INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)')
      .run(username.trim(), hashPassword(password), 'admin', now());
    setSessionCookie(reply, createSession(Number(r.lastInsertRowid)), req);
    return { ok: true };
  });

  app.post<{ Body: { username: string; password: string; code?: string } }>('/api/v1/auth/login', async (req, reply) => {
    if (throttled(req.ip)) return reply.code(429).send({ error: 'throttled', message: 'Too many attempts. Try again in 15 minutes.' });
    const { username, password, code } = req.body ?? ({} as never);
    const u = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username ?? '')) as UserRow | undefined;
    if (!u || !verifyPassword(String(password ?? ''), u.password_hash)) {
      fail(req.ip);
      return reply.code(401).send({ error: 'invalid', message: 'Wrong username or password.' });
    }
    if (u.totp_enabled) {
      if (!code) return reply.code(401).send({ error: 'totp_required', message: 'Enter the code from your authenticator app.' });
      if (!verifyTotp(u.totp_secret!, String(code))) {
        fail(req.ip);
        return reply.code(401).send({ error: 'totp_invalid', message: 'That code did not match.' });
      }
    }
    failures.delete(req.ip);
    setSessionCookie(reply, createSession(u.id), req);
    return { ok: true };
  });

  app.post('/api/v1/auth/logout', async (req, reply) => {
    const t = req.cookies[SESSION_COOKIE];
    if (t) destroySession(t);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.post<{ Body: { current: string; next: string } }>('/api/v1/auth/password', { preHandler: requireUser() }, async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.principal!.id) as unknown as UserRow;
    if (!verifyPassword(String(req.body?.current ?? ''), u.password_hash))
      return reply.code(400).send({ error: 'invalid', message: 'Current password is wrong.' });
    if (!req.body?.next || req.body.next.length < 8)
      return reply.code(400).send({ error: 'invalid', message: 'New password needs at least 8 characters.' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(req.body.next), u.id);
    return { ok: true };
  });

  // 2FA: start → returns secret + QR; enable → confirms with a code; disable → needs a code.
  app.post('/api/v1/auth/2fa/start', { preHandler: requireUser() }, async (req) => {
    const secret = newTotpSecret();
    db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(secret, req.principal!.id);
    const url = otpauthUrl(secret, req.principal!.name);
    return { secret, otpauthUrl: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) };
  });

  app.post<{ Body: { code: string } }>('/api/v1/auth/2fa/enable', { preHandler: requireUser() }, async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.principal!.id) as unknown as UserRow;
    if (!u.totp_secret || !verifyTotp(u.totp_secret, String(req.body?.code ?? '')))
      return reply.code(400).send({ error: 'totp_invalid', message: 'That code did not match. Check the time on your phone.' });
    db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(u.id);
    return { ok: true };
  });

  app.post<{ Body: { code: string } }>('/api/v1/auth/2fa/disable', { preHandler: requireUser() }, async (req, reply) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.principal!.id) as unknown as UserRow;
    if (u.totp_enabled && !verifyTotp(u.totp_secret!, String(req.body?.code ?? '')))
      return reply.code(400).send({ error: 'totp_invalid', message: 'That code did not match.' });
    db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(u.id);
    return { ok: true };
  });
}
