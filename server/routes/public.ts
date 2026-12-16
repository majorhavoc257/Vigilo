import type { FastifyInstance } from 'fastify';
import { db, getSetting } from '../db.js';
import type { MonitorRow } from '../checks/types.js';
import { STATUS } from '../checks/types.js';
import { dailyBars, latest, overallStatus, recentBeats, uptime } from '../stats.js';
import { BADGE_COLORS, badge } from '../badge.js';

export interface StatusPageSettings {
  title: string;
  description: string;
  showLatency: boolean;
  allowedOrigins: string[]; // empty = any site may embed
  footer: string;
}

export const DEFAULT_STATUS_PAGE: StatusPageSettings = {
  title: 'Service status',
  description: '',
  showLatency: true,
  allowedOrigins: [],
  footer: '',
};

export const statusPageSettings = () => ({ ...DEFAULT_STATUS_PAGE, ...getSetting<Partial<StatusPageSettings>>('statusPage', {}) });

const STATUS_NAME: Record<number, string> = { 0: 'down', 1: 'up', 2: 'pending', 3: 'maintenance' };

function publicMonitors() {
  return db.prepare('SELECT * FROM monitors WHERE public = 1 AND active = 1 ORDER BY group_name, sort, id').all() as unknown as MonitorRow[];
}

export function buildPublicStatus() {
  const s = statusPageSettings();
  const monitors = publicMonitors().map((m) => {
    const last = latest(m.id);
    const up = uptime(m.id);
    return {
      id: m.id,
      name: m.name,
      group: m.group_name,
      status: last ? STATUS_NAME[last.status] : 'unknown',
      latencyMs: s.showLatency ? last?.latencyMs ?? null : undefined,
      uptime24h: up.h24,
      uptime90d: up.d90,
      days: dailyBars(m.id, 90).map((d) => d.uptime === null ? null : Math.round(d.uptime * 10) / 10),
      recent: recentBeats(m.id, 40).map((b) => STATUS_NAME[b.status]),
    };
  });
  const groups: { name: string; monitors: typeof monitors }[] = [];
  for (const m of monitors) {
    let g = groups.find((x) => x.name === m.group);
    if (!g) groups.push((g = { name: m.group, monitors: [] }));
    g.monitors.push(m);
  }
  const ids = monitors.map((m) => m.id);
  const events = ids.length
    ? db
        .prepare(
          `SELECT e.ts, e.status, m.name AS monitor FROM events e JOIN monitors m ON m.id = e.monitor_id
           WHERE m.public = 1 AND e.ts > ? ORDER BY e.ts DESC LIMIT 20`,
        )
        .all(Date.now() - 14 * 86_400_000)
        .map((e) => ({ ...(e as object), status: STATUS_NAME[(e as { status: number }).status] }))
    : [];
  const rawStatuses = publicMonitors().map((m) => latest(m.id)?.status).filter((x) => x !== STATUS.PENDING);
  return {
    title: s.title,
    description: s.description,
    footer: s.footer,
    overall: overallStatus(rawStatuses),
    groups,
    events,
    updatedAt: Date.now(),
  };
}

export function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const allowed = statusPageSettings().allowedOrigins;
  if (allowed.length === 0) return true;
  return allowed.some((a) => a.replace(/\/$/, '').toLowerCase() === origin.toLowerCase());
}

export default async function publicRoutes(app: FastifyInstance) {
  // CORS for everything meant to be embedded on other sites.
  app.addHook('onRequest', async (req, reply) => {
    if (!/^\/(api\/v1\/public|badge|embed\.js)/.test(req.url)) return;
    const origin = req.headers.origin;
    if (origin && !originAllowed(origin)) {
      return reply.code(403).send({ error: 'forbidden', message: 'This site is not allowed to embed the status page.' });
    }
    if (origin) {
      reply.header('access-control-allow-origin', origin);
      reply.header('vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      reply.header('access-control-allow-methods', 'GET, OPTIONS');
      reply.header('access-control-max-age', '86400');
      return reply.code(204).send();
    }
  });

  app.get('/api/v1/public/status', async (_req, reply) => {
    reply.header('cache-control', 'public, max-age=15');
    return buildPublicStatus();
  });

  app.get<{ Params: { id: string } }>('/api/v1/public/monitors/:id', async (req, reply) => {
    const status = buildPublicStatus();
    const m = status.groups.flatMap((g) => g.monitors).find((x) => x.id === Number(req.params.id));
    if (!m) return reply.code(404).send({ error: 'not_found', message: 'No public monitor with that id.' });
    return m;
  });

  const publicRow = (id: string) =>
    db.prepare('SELECT * FROM monitors WHERE id = ? AND public = 1').get(Number(id)) as MonitorRow | undefined;

  app.get<{ Params: { id: string }; Querystring: { label?: string } }>('/badge/:id/status.svg', async (req, reply) => {
    const m = publicRow(req.params.id);
    reply.type('image/svg+xml').header('cache-control', 'public, max-age=30');
    if (!m) return badge(req.query.label ?? 'status', 'not found', BADGE_COLORS.unknown);
    const s = latest(m.id)?.status;
    const name = s === undefined ? 'unknown' : STATUS_NAME[s];
    const color = s === STATUS.UP ? BADGE_COLORS.up : s === STATUS.DOWN ? BADGE_COLORS.down : s === STATUS.PENDING ? BADGE_COLORS.pending : BADGE_COLORS.unknown;
    return badge(req.query.label ?? m.name, name, color);
  });

  app.get<{ Params: { id: string }; Querystring: { label?: string; window?: string } }>('/badge/:id/uptime.svg', async (req, reply) => {
    const m = publicRow(req.params.id);
    reply.type('image/svg+xml').header('cache-control', 'public, max-age=300');
    const win = (['24h', '7d', '30d', '90d'].includes(req.query.window ?? '') ? req.query.window : '30d') as string;
    if (!m) return badge(req.query.label ?? 'uptime', 'not found', BADGE_COLORS.unknown);
    const u = uptime(m.id);
    const v = { '24h': u.h24, '7d': u.d7, '30d': u.d30, '90d': u.d90 }[win] ?? null;
    const color = v === null ? BADGE_COLORS.unknown : v >= 99 ? BADGE_COLORS.up : v >= 95 ? BADGE_COLORS.pending : BADGE_COLORS.down;
    return badge(req.query.label ?? `uptime ${win}`, v === null ? 'no data' : `${v.toFixed(2)}%`, color);
  });
}
