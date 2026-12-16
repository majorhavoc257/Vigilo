import { randomBytes } from 'node:crypto';
import { db } from './db.js';
import type { MonitorRow, MonitorType } from './checks/types.js';
import { latest, uptime } from './stats.js';

export const MONITOR_TYPES: MonitorType[] = ['http', 'keyword', 'tcp', 'ping', 'dns', 'docker', 'push'];

export interface MonitorInput {
  name?: string;
  type?: MonitorType;
  config?: Record<string, unknown>;
  intervalS?: number;
  retries?: number;
  timeoutS?: number;
  group?: string;
  tags?: string[];
  public?: boolean;
  active?: boolean;
}

export class ValidationError extends Error {
  constructor(public details: string[]) {
    super(details.join('; '));
  }
}

const clampInt = (v: unknown, min: number, max: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
};

function validUrl(s: unknown) {
  try {
    const u = new URL(String(s));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Checks and normalises input; `existing` supplies defaults for partial updates. */
export function normaliseMonitor(input: MonitorInput, existing?: MonitorRow) {
  const errs: string[] = [];
  const type = (input.type ?? existing?.type) as MonitorType;
  if (!MONITOR_TYPES.includes(type)) errs.push(`type must be one of ${MONITOR_TYPES.join(', ')}`);
  const name = String(input.name ?? existing?.name ?? '').trim();
  if (!name) errs.push('name is required');
  const cfg = (input.config ?? (existing ? JSON.parse(existing.config) : {})) as Record<string, unknown>;

  switch (type) {
    case 'http':
    case 'keyword':
      if (!validUrl(cfg.url)) errs.push('config.url must be an http(s) URL');
      if (type === 'keyword' && !cfg.keyword) errs.push('config.keyword is required');
      break;
    case 'tcp':
      if (!cfg.host) errs.push('config.host is required');
      if (!(Number(cfg.port) > 0 && Number(cfg.port) < 65536)) errs.push('config.port must be 1-65535');
      break;
    case 'ping':
      if (!cfg.host) errs.push('config.host is required');
      break;
    case 'dns':
      if (!cfg.hostname) errs.push('config.hostname is required');
      if (cfg.recordType && !['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA', 'PTR', 'SOA'].includes(String(cfg.recordType).toUpperCase()))
        errs.push('config.recordType is not supported');
      break;
    case 'docker':
      if (!cfg.container) errs.push('config.container is required');
      break;
  }
  if (errs.length) throw new ValidationError(errs);

  return {
    name: name.slice(0, 120),
    type,
    config: JSON.stringify(cfg),
    interval_s: clampInt(input.intervalS ?? existing?.interval_s, 10, 86_400, 60),
    retries: clampInt(input.retries ?? existing?.retries, 0, 10, 1),
    timeout_s: clampInt(input.timeoutS ?? existing?.timeout_s, 1, 120, 10),
    group_name: String(input.group ?? existing?.group_name ?? '').trim().slice(0, 80),
    tags: JSON.stringify((input.tags ?? (existing ? JSON.parse(existing.tags) : [])).map(String).slice(0, 20)),
    public: (input.public ?? (existing ? !!existing.public : true)) ? 1 : 0,
    active: (input.active ?? (existing ? !!existing.active : true)) ? 1 : 0,
  };
}

export function createMonitor(input: MonitorInput): number {
  const m = normaliseMonitor(input);
  const pushToken = m.type === 'push' ? randomBytes(16).toString('base64url') : null;
  const sort = (db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM monitors').get() as { s: number }).s;
  const r = db
    .prepare(
      `INSERT INTO monitors (name, type, config, interval_s, retries, timeout_s, group_name, tags, public, active, push_token, sort, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(m.name, m.type, m.config, m.interval_s, m.retries, m.timeout_s, m.group_name, m.tags, m.public, m.active, pushToken, sort, Date.now());
  return Number(r.lastInsertRowid);
}

export function updateMonitor(id: number, input: MonitorInput): boolean {
  const existing = getMonitorRow(id);
  if (!existing) return false;
  const m = normaliseMonitor(input, existing);
  const pushToken = m.type === 'push' ? existing.push_token ?? randomBytes(16).toString('base64url') : null;
  db.prepare(
    `UPDATE monitors SET name = ?, type = ?, config = ?, interval_s = ?, retries = ?, timeout_s = ?, group_name = ?,
     tags = ?, public = ?, active = ?, push_token = ? WHERE id = ?`,
  ).run(m.name, m.type, m.config, m.interval_s, m.retries, m.timeout_s, m.group_name, m.tags, m.public, m.active, pushToken, id);
  return true;
}

export const getMonitorRow = (id: number) =>
  db.prepare('SELECT * FROM monitors WHERE id = ?').get(id) as MonitorRow | undefined;

export const listMonitorRows = () =>
  db.prepare('SELECT * FROM monitors ORDER BY group_name, sort, id').all() as unknown as MonitorRow[];

export function serialiseMonitor(m: MonitorRow, baseUrl: string) {
  const cert = db.prepare('SELECT issuer, subject, valid_to AS validTo, checked_at AS checkedAt FROM certs WHERE monitor_id = ?').get(m.id) as
    | { issuer: string; subject: string; validTo: number; checkedAt: number }
    | undefined;
  const last = latest(m.id);
  return {
    id: m.id,
    name: m.name,
    type: m.type,
    config: JSON.parse(m.config),
    intervalS: m.interval_s,
    retries: m.retries,
    timeoutS: m.timeout_s,
    group: m.group_name,
    tags: JSON.parse(m.tags) as string[],
    public: !!m.public,
    active: !!m.active,
    pushUrl: m.push_token ? `${baseUrl}/api/v1/push/${m.push_token}` : undefined,
    status: last?.status ?? null,
    lastCheck: last ?? null,
    uptime: uptime(m.id),
    cert: cert ?? null,
    createdAt: m.created_at,
  };
}
