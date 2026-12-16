import type { FastifyInstance } from 'fastify';
import { db, getSetting, setSetting } from '../db.js';
import { createApiKey, hashPassword, requireAdmin, requireUser, type Scope } from '../auth.js';
import { DEFAULT_STATUS_PAGE, statusPageSettings, type StatusPageSettings } from './public.js';

export default async function settingsRoutes(app: FastifyInstance) {
  app.get('/api/v1/settings', { preHandler: requireUser() }, async () => ({
    publicUrl: getSetting('publicUrl', ''),
    retentionDays: getSetting('retentionDays', 180),
    statusPage: statusPageSettings(),
  }));

  app.patch<{ Body: { publicUrl?: string; retentionDays?: number; statusPage?: Partial<StatusPageSettings> } }>(
    '/api/v1/settings',
    { preHandler: requireAdmin() },
    async (req, reply) => {
      const b = req.body ?? {};
      if (b.publicUrl !== undefined) {
        const v = String(b.publicUrl).trim();
        if (v && !/^https?:\/\/[^\s/]+/.test(v)) return reply.code(400).send({ error: 'invalid', message: 'Public URL must start with http:// or https://' });
        setSetting('publicUrl', v.replace(/\/$/, ''));
      }
      if (b.retentionDays !== undefined) setSetting('retentionDays', Math.min(3650, Math.max(7, Math.round(Number(b.retentionDays) || 180))));
      if (b.statusPage) {
        const cur = statusPageSettings();
        const next: StatusPageSettings = {
          title: String(b.statusPage.title ?? cur.title).slice(0, 120) || DEFAULT_STATUS_PAGE.title,
          description: String(b.statusPage.description ?? cur.description).slice(0, 1000),
          footer: String(b.statusPage.footer ?? cur.footer).slice(0, 500),
          showLatency: b.statusPage.showLatency ?? cur.showLatency,
          allowedOrigins: (b.statusPage.allowedOrigins ?? cur.allowedOrigins)
            .map((o) => String(o).trim().replace(/\/$/, ''))
            .filter(Boolean)
            .slice(0, 100),
        };
        setSetting('statusPage', next);
      }
      return { ok: true };
    },
  );

  // API keys
  app.get('/api/v1/keys', { preHandler: requireAdmin() }, async () => ({
    keys: db.prepare('SELECT id, name, prefix, scopes, created_at AS createdAt, last_used_at AS lastUsedAt FROM api_keys ORDER BY id').all()
      .map((k) => ({ ...(k as object), scopes: JSON.parse((k as { scopes: string }).scopes) })),
  }));

  app.post<{ Body: { name: string; scopes: Scope[] } }>('/api/v1/keys', { preHandler: requireAdmin() }, async (req, reply) => {
    const name = String(req.body?.name ?? '').trim();
    const scopes = (req.body?.scopes ?? ['read']).filter((s): s is Scope => s === 'read' || s === 'write');
    if (!name) return reply.code(400).send({ error: 'invalid', message: 'Give the key a name.' });
    if (scopes.includes('write') && !scopes.includes('read')) scopes.push('read');
    const k = createApiKey(name, scopes.length ? scopes : ['read']);
    return reply.code(201).send({ id: k.id, key: k.key, message: 'Copy this key now. It will not be shown again.' });
  });

  app.delete<{ Params: { id: string } }>('/api/v1/keys/:id', { preHandler: requireAdmin() }, async (req, reply) => {
    db.prepare('DELETE FROM api_keys WHERE id = ?').run(Number(req.params.id));
    return reply.code(204).send();
  });

  // Users: admin + viewers (friends and family who can see private monitors).
  app.get('/api/v1/users', { preHandler: requireAdmin() }, async () => ({
    users: db.prepare('SELECT id, username, role, totp_enabled AS totpEnabled, created_at AS createdAt FROM users ORDER BY id').all(),
  }));

  app.post<{ Body: { username: string; password: string; role?: string } }>('/api/v1/users', { preHandler: requireAdmin() }, async (req, reply) => {
    const { username, password } = req.body ?? ({} as never);
    const role = req.body?.role === 'admin' ? 'admin' : 'viewer';
    if (!username?.trim() || !password || password.length < 8)
      return reply.code(400).send({ error: 'invalid', message: 'Username and a password of at least 8 characters are required.' });
    try {
      const r = db.prepare('INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)').run(username.trim(), hashPassword(password), role, Date.now());
      return reply.code(201).send({ id: Number(r.lastInsertRowid) });
    } catch {
      return reply.code(409).send({ error: 'conflict', message: 'That username is taken.' });
    }
  });

  app.delete<{ Params: { id: string } }>('/api/v1/users/:id', { preHandler: requireAdmin() }, async (req, reply) => {
    const id = Number(req.params.id);
    if (id === req.principal!.id) return reply.code(400).send({ error: 'invalid', message: 'You cannot delete yourself.' });
    const admins = (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND id != ?").get(id) as { n: number }).n;
    if (admins === 0) return reply.code(400).send({ error: 'invalid', message: 'Keep at least one admin.' });
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return reply.code(204).send();
  });
}
