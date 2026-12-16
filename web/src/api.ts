export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: string[]) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? res.statusText, data.details);
  return data as T;
}

export type MonitorType = 'http' | 'keyword' | 'tcp' | 'ping' | 'dns' | 'docker' | 'push';

export interface Heartbeat { ts: number; status: number; latencyMs: number | null; message: string }

export interface Monitor {
  id: number;
  name: string;
  type: MonitorType;
  config: Record<string, any>;
  intervalS: number;
  retries: number;
  timeoutS: number;
  group: string;
  tags: string[];
  public: boolean;
  active: boolean;
  pushUrl?: string;
  status: number | null;
  lastCheck: Heartbeat | null;
  uptime: { h24: number | null; d7: number | null; d30: number | null; d90: number | null; avgLatency24h: number | null };
  cert: { issuer: string; subject: string; validTo: number; checkedAt: number } | null;
}

export interface PublicMonitor {
  id: number;
  name: string;
  group: string;
  status: 'up' | 'down' | 'pending' | 'maintenance' | 'unknown';
  latencyMs?: number | null;
  uptime24h: number | null;
  uptime90d: number | null;
  days: (number | null)[];
  recent: string[];
}

export interface PublicStatus {
  title: string;
  description: string;
  footer: string;
  overall: 'up' | 'degraded' | 'down' | 'unknown';
  groups: { name: string; monitors: PublicMonitor[] }[];
  events: { ts: number; status: string; monitor: string }[];
  updatedAt: number;
}

export const STATUS_NAME = ['down', 'up', 'pending', 'maintenance'] as const;
export const statusName = (s: number | null | undefined, active = true) =>
  !active ? 'paused' : s === null || s === undefined ? 'unknown' : STATUS_NAME[s] ?? 'unknown';

export const fmtPct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${v >= 99.995 ? '100' : v.toFixed(2)}%`);
export const fmtMs = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${v} ms`);

export function timeAgo(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
