export type MonitorType = 'http' | 'keyword' | 'tcp' | 'ping' | 'dns' | 'docker' | 'push';

export const STATUS = { DOWN: 0, UP: 1, PENDING: 2, MAINTENANCE: 3 } as const;

export interface CheckResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
}

export interface MonitorRow {
  id: number;
  name: string;
  type: MonitorType;
  config: string;
  interval_s: number;
  retries: number;
  timeout_s: number;
  group_name: string;
  tags: string;
  public: number;
  active: number;
  push_token: string | null;
  sort: number;
  created_at: number;
}

export interface HttpConfig {
  url: string;
  method?: string;
  expectedStatus?: string;
  keyword?: string;
  invertKeyword?: boolean;
  ignoreTls?: boolean;
  headers?: Record<string, string>;
  body?: string;
}
export interface TcpConfig { host: string; port: number }
export interface PingConfig { host: string }
export interface DnsConfig { hostname: string; recordType?: string; resolver?: string; expected?: string }
export interface DockerConfig { container: string; socketPath?: string }

export function statusMatches(code: number, spec = '200-299'): boolean {
  return spec.split(',').some((part) => {
    const p = part.trim();
    if (!p) return false;
    if (p.includes('-')) {
      const [a, b] = p.split('-').map(Number);
      return code >= a && code <= b;
    }
    if (/^\dxx$/i.test(p)) return Math.floor(code / 100) === Number(p[0]);
    return code === Number(p);
  });
}
