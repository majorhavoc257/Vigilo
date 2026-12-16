import { EventEmitter } from 'node:events';
import { db, getSetting, now } from './db.js';
import { checkHttp, fetchCert } from './checks/http.js';
import { checkDns, checkPing, checkTcp } from './checks/net.js';
import { checkDocker } from './checks/docker.js';
import type { CheckResult, MonitorRow } from './checks/types.js';
import { STATUS } from './checks/types.js';

export interface Beat {
  monitorId: number;
  ts: number;
  status: number;
  latencyMs: number | null;
  message: string;
}

/** Emits 'beat' for every check and 'change' when a monitor goes up or down. */
export const bus = new EventEmitter();
bus.setMaxListeners(0);

const CERT_EVERY_MS = 6 * 3_600_000;

class Scheduler {
  private timers = new Map<number, NodeJS.Timeout>();
  private failures = new Map<number, number>();
  private lastCert = new Map<number, number>();
  private running = new Set<number>();

  start() {
    const rows = db.prepare('SELECT * FROM monitors WHERE active = 1').all() as unknown as MonitorRow[];
    rows.forEach((m, i) => this.schedule(m, Math.min(i * 250, 10_000)));
    setInterval(() => this.prune(), 3_600_000).unref();
  }

  stopAll() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  reload(id: number) {
    this.stop(id);
    const m = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as MonitorRow | undefined;
    if (m && m.active) this.schedule(m, 0);
  }

  stop(id: number) {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    this.failures.delete(id);
  }

  private schedule(m: MonitorRow, delayMs: number) {
    const t = setTimeout(() => void this.tick(m.id), delayMs);
    t.unref?.();
    this.timers.set(m.id, t);
  }

  async checkNow(id: number): Promise<Beat | undefined> {
    const m = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as MonitorRow | undefined;
    if (!m) return undefined;
    return this.run(m);
  }

  private async tick(id: number) {
    const m = db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as MonitorRow | undefined;
    if (!m || !m.active) return this.stop(id);
    try {
      await this.run(m);
    } finally {
      if (this.timers.has(id)) this.schedule(m, Math.max(5, m.interval_s) * 1000);
    }
  }

  private async run(m: MonitorRow): Promise<Beat | undefined> {
    if (this.running.has(m.id)) return undefined;
    this.running.add(m.id);
    try {
      const cfg = JSON.parse(m.config || '{}');
      let result: CheckResult;
      switch (m.type) {
        case 'http':
          result = await checkHttp(cfg, m.timeout_s, false);
          break;
        case 'keyword':
          result = await checkHttp(cfg, m.timeout_s, true);
          break;
        case 'tcp':
          result = await checkTcp(cfg, m.timeout_s);
          break;
        case 'ping':
          result = await checkPing(cfg, m.timeout_s);
          break;
        case 'dns':
          result = await checkDns(cfg, m.timeout_s);
          break;
        case 'docker':
          result = await checkDocker(cfg, m.timeout_s);
          break;
        case 'push':
          result = checkPushSilence(m);
          if (result.ok) return undefined; // pushes record their own beats
          break;
        default:
          result = { ok: false, message: `Unknown monitor type ${m.type}` };
      }
      if ((m.type === 'http' || m.type === 'keyword') && String(cfg.url ?? '').startsWith('https:')) {
        void this.maybeCert(m, cfg.url);
      }
      return this.record(m, result);
    } finally {
      this.running.delete(m.id);
    }
  }

  record(m: MonitorRow, result: CheckResult): Beat {
    let status: number = result.ok ? STATUS.UP : STATUS.DOWN;
    if (result.ok) this.failures.set(m.id, 0);
    else {
      const n = (this.failures.get(m.id) ?? 0) + 1;
      this.failures.set(m.id, n);
      const prev = lastStatus(m.id);
      if (n <= m.retries && prev !== STATUS.DOWN) status = STATUS.PENDING;
    }
    const beat: Beat = {
      monitorId: m.id,
      ts: now(),
      status,
      latencyMs: result.latencyMs ?? null,
      message: result.message,
    };
    const prev = lastStatus(m.id);
    db.prepare('INSERT INTO heartbeats (monitor_id, ts, status, latency_ms, message) VALUES (?, ?, ?, ?, ?)').run(
      m.id,
      beat.ts,
      beat.status,
      beat.latencyMs,
      beat.message,
    );
    if (status !== STATUS.PENDING && prev !== status && !(prev === undefined && status === STATUS.UP)) {
      db.prepare('INSERT INTO events (monitor_id, ts, status, message) VALUES (?, ?, ?, ?)').run(
        m.id,
        beat.ts,
        status,
        beat.message,
      );
      bus.emit('change', { ...beat, name: m.name, previous: prev ?? null });
    }
    bus.emit('beat', beat);
    return beat;
  }

  private async maybeCert(m: MonitorRow, url: string) {
    const last = this.lastCert.get(m.id) ?? 0;
    if (now() - last < CERT_EVERY_MS) return;
    this.lastCert.set(m.id, now());
    const c = await fetchCert(url, m.timeout_s);
    if (!c) return;
    db.prepare(
      `INSERT INTO certs (monitor_id, issuer, subject, valid_to, checked_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(monitor_id) DO UPDATE SET issuer = excluded.issuer, subject = excluded.subject,
       valid_to = excluded.valid_to, checked_at = excluded.checked_at`,
    ).run(m.id, c.issuer, c.subject, c.validTo, now());
  }

  private prune() {
    const days = getSetting<number>('retentionDays', 180);
    db.prepare('DELETE FROM heartbeats WHERE ts < ?').run(now() - days * 86_400_000);
  }
}

/** Last recorded non-pending status, used to tell real changes from retries. */
function lastStatus(monitorId: number): number | undefined {
  const r = db
    .prepare('SELECT status FROM heartbeats WHERE monitor_id = ? AND status != 2 ORDER BY ts DESC LIMIT 1')
    .get(monitorId) as { status: number } | undefined;
  return r?.status;
}

function checkPushSilence(m: MonitorRow): CheckResult {
  const r = db
    .prepare('SELECT ts, status FROM heartbeats WHERE monitor_id = ? ORDER BY ts DESC LIMIT 1')
    .get(m.id) as { ts: number; status: number } | undefined;
  const graceMs = m.interval_s * 1000 * 1.5;
  const since = r ? now() - r.ts : Infinity;
  if (r && r.status === STATUS.DOWN && since < graceMs) return { ok: true, message: '' }; // already reported
  if (since > graceMs) {
    return { ok: false, message: r ? `No push for ${Math.round(since / 1000)}s` : 'No push received yet' };
  }
  return { ok: true, message: '' };
}

export const scheduler = new Scheduler();
