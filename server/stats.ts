import { db, now } from './db.js';
import { STATUS } from './checks/types.js';

export interface Uptime {
  h24: number | null;
  d7: number | null;
  d30: number | null;
  d90: number | null;
  avgLatency24h: number | null;
}

function uptimeSince(monitorId: number, sinceMs: number): number | null {
  const r = db
    .prepare(
      `SELECT SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up,
              SUM(CASE WHEN status = 0 THEN 1 ELSE 0 END) AS down
       FROM heartbeats WHERE monitor_id = ? AND ts >= ?`,
    )
    .get(monitorId, sinceMs) as { up: number | null; down: number | null };
  const total = (r.up ?? 0) + (r.down ?? 0);
  return total === 0 ? null : Math.round(((r.up ?? 0) / total) * 100_000) / 1000;
}

export function uptime(monitorId: number): Uptime {
  const t = now();
  const lat = db
    .prepare('SELECT AVG(latency_ms) AS a FROM heartbeats WHERE monitor_id = ? AND ts >= ? AND status = 1')
    .get(monitorId, t - 86_400_000) as { a: number | null };
  return {
    h24: uptimeSince(monitorId, t - 86_400_000),
    d7: uptimeSince(monitorId, t - 7 * 86_400_000),
    d30: uptimeSince(monitorId, t - 30 * 86_400_000),
    d90: uptimeSince(monitorId, t - 90 * 86_400_000),
    avgLatency24h: lat.a === null ? null : Math.round(lat.a),
  };
}

export function latest(monitorId: number) {
  return db
    .prepare('SELECT ts, status, latency_ms AS latencyMs, message FROM heartbeats WHERE monitor_id = ? ORDER BY ts DESC LIMIT 1')
    .get(monitorId) as { ts: number; status: number; latencyMs: number | null; message: string } | undefined;
}

export function recentBeats(monitorId: number, limit = 50) {
  const rows = db
    .prepare(
      'SELECT ts, status, latency_ms AS latencyMs, message FROM heartbeats WHERE monitor_id = ? ORDER BY ts DESC LIMIT ?',
    )
    .all(monitorId, limit) as { ts: number; status: number; latencyMs: number | null; message: string }[];
  return rows.reverse();
}

/** One entry per day for the last `days` days, oldest first; null where nothing was checked. */
export function dailyBars(monitorId: number, days = 90) {
  const dayMs = 86_400_000;
  const end = Math.floor(now() / dayMs) * dayMs + dayMs;
  const start = end - days * dayMs;
  const rows = db
    .prepare(
      `SELECT CAST((ts - ?) / ? AS INTEGER) AS d,
              SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up,
              SUM(CASE WHEN status = 0 THEN 1 ELSE 0 END) AS down
       FROM heartbeats WHERE monitor_id = ? AND ts >= ? GROUP BY d`,
    )
    .all(start, dayMs, monitorId, start) as { d: number; up: number; down: number }[];
  const byDay = new Map(rows.map((r) => [Number(r.d), r]));
  return Array.from({ length: days }, (_, i) => {
    const r = byDay.get(i);
    const total = r ? r.up + r.down : 0;
    return { day: new Date(start + i * dayMs).toISOString().slice(0, 10), uptime: total ? (r!.up / total) * 100 : null };
  });
}

export function overallStatus(statuses: (number | undefined)[]): 'up' | 'degraded' | 'down' | 'unknown' {
  const known = statuses.filter((s): s is number => s !== undefined);
  if (known.length === 0) return 'unknown';
  const down = known.filter((s) => s === STATUS.DOWN).length;
  if (down === 0) return 'up';
  return down === known.length ? 'down' : 'degraded';
}
