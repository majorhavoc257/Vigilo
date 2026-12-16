import { connect } from 'node:net';
import { execFile } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import type { CheckResult, DnsConfig, PingConfig, TcpConfig } from './types.js';
import { describeError } from './http.js';

export function checkTcp(cfg: TcpConfig, timeoutS: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const started = performance.now();
    const socket = connect({ host: cfg.host, port: Number(cfg.port) });
    socket.setTimeout(timeoutS * 1000);
    const finish = (r: CheckResult) => {
      socket.destroy();
      resolve(r);
    };
    socket.once('connect', () =>
      finish({ ok: true, latencyMs: Math.round(performance.now() - started), message: `Port ${cfg.port} open` }),
    );
    socket.once('timeout', () => finish({ ok: false, message: 'Timed out' }));
    socket.once('error', (err) => finish({ ok: false, message: describeError(err) }));
  });
}

const HOST_RE = /^[a-zA-Z0-9.:_-]+$/;

export function checkPing(cfg: PingConfig, timeoutS: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    if (!HOST_RE.test(cfg.host)) return resolve({ ok: false, message: 'Invalid host name' });
    execFile('ping', ['-c', '1', '-W', String(Math.max(1, timeoutS)), cfg.host], { timeout: (timeoutS + 2) * 1000 }, (err, stdout) => {
      const m = /time[=<]([\d.]+)\s*ms/.exec(stdout ?? '');
      if (err) return resolve({ ok: false, message: m ? 'Packet loss' : 'No reply' });
      const latencyMs = m ? Math.round(Number(m[1])) : undefined;
      resolve({ ok: true, latencyMs, message: latencyMs !== undefined ? `Reply in ${latencyMs} ms` : 'Reply received' });
    });
  });
}

export async function checkDns(cfg: DnsConfig, timeoutS: number): Promise<CheckResult> {
  const resolver = new Resolver({ timeout: timeoutS * 1000, tries: 1 });
  if (cfg.resolver) resolver.setServers([cfg.resolver]);
  const type = (cfg.recordType ?? 'A').toUpperCase();
  const started = performance.now();
  try {
    const raw = (await resolver.resolve(cfg.hostname, type)) as unknown[];
    const latencyMs = Math.round(performance.now() - started);
    const values = raw.map((v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.join('') : JSON.stringify(v)));
    if (values.length === 0) return { ok: false, latencyMs, message: `No ${type} records` };
    if (cfg.expected && !values.some((v) => v.includes(cfg.expected!))) {
      return { ok: false, latencyMs, message: `Expected ${cfg.expected}, got ${values.join(', ')}`.slice(0, 300) };
    }
    return { ok: true, latencyMs, message: values.join(', ').slice(0, 300) };
  } catch (err) {
    return { ok: false, latencyMs: Math.round(performance.now() - started), message: describeError(err) };
  }
}
