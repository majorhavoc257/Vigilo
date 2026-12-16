import type { FastifyInstance, FastifyRequest } from 'fastify';
import { db, getSetting } from '../db.js';
import { requireScope } from '../auth.js';
import {
  ValidationError,
  createMonitor,
  getMonitorRow,
  listMonitorRows,
  serialiseMonitor,
  updateMonitor,
  type MonitorInput,
} from '../monitors-model.js';
import { bus, scheduler, type Beat } from '../monitor.js';
import { dailyBars, recentBeats } from '../stats.js';
import { discoverContainers } from '../checks/docker.js';
import { STATUS } from '../checks/types.js';

export function baseUrl(req: FastifyRequest): string {
  const configured = getSetting<string>('publicUrl', '');
  if (configured) return configured.replace(/\/$/, '');
  return `${req.protocol}://${req.host}`;
}

type IdParams = { Params: { id: string } };

export default async function monitorRoutes(app: FastifyInstance) {
  const read = { preHandler: requireScope('read') };
  const write = { preHandler: requireScope('write') };

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ValidationError) return reply.code(400).send({ error: 'invalid', message: err.message, details: err.details });
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? 'server_error' : 'bad_request', message: (err as Error).message });
  });

  app.get<{ Querystring: { beats?: string } }>('/api/v1/monitors', read, async (req) => {
    const base = baseUrl(req);
    const beats = Math.min(100, Math.max(0, Number(req.query.beats ?? 0)));
    return {
      monitors: listMonitorRows().map((m) => ({
        ...serialiseMonitor(m, base),
        ...(beats ? { recent: recentBeats(m.id, beats).map((b) => b.status) } : {}),
      })),
    };
  });

  app.get<IdParams>('/api/v1/monitors/:id', read, async (req, reply) => {
    const m = getMonitorRow(Number(req.params.id));
    if (!m) return reply.code(404).send({ error: 'not_found', message: 'No such monitor.' });
    return serialiseMonitor(m, baseUrl(req));
  });

  app.post<{ Body: MonitorInput }>('/api/v1/monitors', write, async (req, reply) => {
    const id = createMonitor(req.body ?? {});
    scheduler.reload(id);
    return reply.code(201).send(serialiseMonitor(getMonitorRow(id)!, baseUrl(req)));
  });

  app.patch<IdParams & { Body: MonitorInput }>('/api/v1/monitors/:id', write, async (req, reply) => {
    const id = Number(req.params.id);
    if (!updateMonitor(id, req.body ?? {})) return reply.code(404).send({ error: 'not_found', message: 'No such monitor.' });
    scheduler.reload(id);
    return serialiseMonitor(getMonitorRow(id)!, baseUrl(req));
  });

  app.delete<IdParams>('/api/v1/monitors/:id', write, async (req, reply) => {
    const id = Number(req.params.id);
    scheduler.stop(id);
    const r = db.prepare('DELETE FROM monitors WHERE id = ?').run(id);
    if (!r.changes) return reply.code(404).send({ error: 'not_found', message: 'No such monitor.' });
    return reply.code(204).send();
  });

  app.post<IdParams>('/api/v1/monitors/:id/check', write, async (req, reply) => {
    const beat = await scheduler.checkNow(Number(req.params.id));
    if (!beat) return reply.code(404).send({ error: 'not_found', message: 'No such monitor, or a check is already running.' });
    return beat;
  });

  app.get<IdParams & { Querystring: { limit?: string } }>('/api/v1/monitors/:id/heartbeats', read, async (req, reply) => {
    const id = Number(req.params.id);
    if (!getMonitorRow(id)) return reply.code(404).send({ error: 'not_found', message: 'No such monitor.' });
    const limit = Math.min(5000, Math.max(1, Number(req.query.limit ?? 200)));
    return { heartbeats: recentBeats(id, limit) };
  });

  app.get<IdParams & { Querystring: { days?: string } }>('/api/v1/monitors/:id/daily', read, async (req) => {
    return { days: dailyBars(Number(req.params.id), Math.min(365, Number(req.query.days ?? 90))) };
  });

  app.get<{ Querystring: { limit?: string } }>('/api/v1/events', read, async (req) => {
    const limit = Math.min(500, Number(req.query.limit ?? 100));
    const events = db
      .prepare(
        `SELECT e.id, e.monitor_id AS monitorId, m.name AS monitorName, e.ts, e.status, e.message
         FROM events e JOIN monitors m ON m.id = e.monitor_id ORDER BY e.ts DESC LIMIT ?`,
      )
      .all(limit);
    return { events };
  });

  app.get('/api/v1/docker/containers', read, async (_req, reply) => {
    try {
      const containers = await discoverContainers();
      const watched = new Set(
        (db.prepare("SELECT config FROM monitors WHERE type = 'docker'").all() as { config: string }[]).map(
          (r) => JSON.parse(r.config).container as string,
        ),
      );
      return { available: true, containers: containers.map((c) => ({ ...c, monitored: watched.has(c.name) })) };
    } catch (err) {
      return reply.code(200).send({ available: false, message: 'Docker socket is not mounted or not readable.', containers: [] });
    }
  });

  // Push monitors: cron jobs and scripts call this to say "I'm alive".
  app.route<{ Params: { token: string }; Querystring: { status?: string; msg?: string; ping?: string } }>({
    method: ['GET', 'POST'],
    url: '/api/v1/push/:token',
    handler: async (req, reply) => {
      const m = db.prepare('SELECT * FROM monitors WHERE push_token = ?').get(req.params.token) as
        | Parameters<typeof scheduler.record>[0]
        | undefined;
      if (!m) return reply.code(404).send({ ok: false, message: 'Unknown push token.' });
      if (!m.active) return { ok: true, message: 'Monitor is paused.' };
      const down = req.query.status === 'down';
      const latencyMs = req.query.ping ? Math.round(Number(req.query.ping)) : undefined;
      scheduler.record(m, { ok: !down, latencyMs: Number.isFinite(latencyMs) ? latencyMs : undefined, message: req.query.msg?.slice(0, 300) || (down ? 'Reported down' : 'Push received') });
      return { ok: true };
    },
  });

  // Live updates for the dashboard and integrations (Server-Sent Events).
  app.get('/api/v1/stream', read, (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    const onBeat = (b: Beat) => res.write(`event: beat\ndata: ${JSON.stringify(b)}\n\n`);
    const onChange = (c: unknown) => res.write(`event: change\ndata: ${JSON.stringify(c)}\n\n`);
    bus.on('beat', onBeat);
    bus.on('change', onChange);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      bus.off('beat', onBeat);
      bus.off('change', onChange);
    });
  });

  app.get('/api/v1/summary', read, async () => {
    const rows = db
      .prepare(
        `SELECT m.id, (SELECT status FROM heartbeats h WHERE h.monitor_id = m.id ORDER BY ts DESC LIMIT 1) AS status
         FROM monitors m WHERE m.active = 1`,
      )
      .all() as { id: number; status: number | null }[];
    const count = (s: number) => rows.filter((r) => r.status === s).length;
    return { total: rows.length, up: count(STATUS.UP), down: count(STATUS.DOWN), pending: count(STATUS.PENDING) };
  });
}
