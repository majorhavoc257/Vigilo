import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { db, now } from './db.js';

export const SESSION_COOKIE = 'vigilo_session';
const SESSION_DAYS = 30;

export type Scope = 'read' | 'write';
export interface Principal {
  kind: 'user' | 'key';
  id: number;
  name: string;
  scopes: Scope[];
}

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
  }
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [algo, saltHex, hashHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

export function userCount(): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
}

export function createSession(userId: number): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    sha256(token),
    userId,
    now() + SESSION_DAYS * 86_400_000,
  );
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  return token;
}

export function destroySession(token: string) {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function setSessionCookie(reply: FastifyReply, token: string, req: FastifyRequest) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: req.protocol === 'https',
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function createApiKey(name: string, scopes: Scope[]): { id: number; key: string } {
  const key = `vgl_${randomBytes(24).toString('base64url')}`;
  const r = db
    .prepare('INSERT INTO api_keys (name, prefix, key_hash, scopes, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, key.slice(0, 10), sha256(key), JSON.stringify(scopes), now());
  return { id: Number(r.lastInsertRowid), key };
}

/** Reads the session cookie or a Bearer API key and attaches the caller to the request. */
export function identify(req: FastifyRequest): Principal | undefined {
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer ')) {
    const key = auth.slice(7).trim();
    const row = db.prepare('SELECT id, name, scopes FROM api_keys WHERE key_hash = ?').get(sha256(key)) as
      | { id: number; name: string; scopes: string }
      | undefined;
    if (!row) return undefined;
    db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), row.id);
    return { kind: 'key', id: row.id, name: row.name, scopes: JSON.parse(row.scopes) };
  }
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return undefined;
  const row = db
    .prepare(
      'SELECT u.id, u.username, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
    )
    .get(sha256(token), now()) as { id: number; username: string; role: string } | undefined;
  if (!row) return undefined;
  const scopes: Scope[] = row.role === 'viewer' ? ['read'] : ['read', 'write'];
  return { kind: 'user', id: row.id, name: row.username, scopes };
}

export function requireScope(scope: Scope) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const p = identify(req);
    if (!p) return reply.code(401).send({ error: 'unauthorized', message: 'Sign in or send an API key.' });
    if (!p.scopes.includes(scope))
      return reply.code(403).send({ error: 'forbidden', message: `This needs the "${scope}" scope.` });
    req.principal = p;
  };
}

export function requireUser() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const p = identify(req);
    if (!p || p.kind !== 'user') return reply.code(401).send({ error: 'unauthorized', message: 'Sign in first.' });
    req.principal = p;
  };
}

export function requireAdmin() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const p = identify(req);
    if (!p || p.kind !== 'user') return reply.code(401).send({ error: 'unauthorized', message: 'Sign in first.' });
    if (!p.scopes.includes('write')) return reply.code(403).send({ error: 'forbidden', message: 'Admins only.' });
    req.principal = p;
  };
}
