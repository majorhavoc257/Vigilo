import { Agent, interceptors, request } from 'undici';
import { connect as tlsConnect } from 'node:tls';
import type { CheckResult, HttpConfig } from './types.js';
import { statusMatches } from './types.js';

const redirects = interceptors.redirect({ maxRedirections: 10 });
const strictAgent = new Agent({ connect: { rejectUnauthorized: true } }).compose(redirects);
const looseAgent = new Agent({ connect: { rejectUnauthorized: false } }).compose(redirects);

export async function checkHttp(cfg: HttpConfig, timeoutS: number, withKeyword: boolean): Promise<CheckResult> {
  const started = performance.now();
  try {
    const res = await request(cfg.url, {
      method: (cfg.method ?? 'GET').toUpperCase() as 'GET',
      headers: { 'user-agent': 'Vigilo-Monitor/0.1', ...(cfg.headers ?? {}) },
      body: cfg.body || undefined,
      dispatcher: cfg.ignoreTls ? looseAgent : strictAgent,
      headersTimeout: timeoutS * 1000,
      bodyTimeout: timeoutS * 1000,
    });
    const text = withKeyword ? await res.body.text() : (await res.body.dump(), '');
    const latencyMs = Math.round(performance.now() - started);
    if (!statusMatches(res.statusCode, cfg.expectedStatus)) {
      return { ok: false, latencyMs, message: `HTTP ${res.statusCode}` };
    }
    if (withKeyword && cfg.keyword) {
      const found = text.includes(cfg.keyword);
      const ok = cfg.invertKeyword ? !found : found;
      return {
        ok,
        latencyMs,
        message: ok
          ? `HTTP ${res.statusCode}, keyword ${cfg.invertKeyword ? 'absent' : 'found'}`
          : `Keyword "${cfg.keyword}" ${cfg.invertKeyword ? 'was found' : 'not found'}`,
      };
    }
    return { ok: true, latencyMs, message: `HTTP ${res.statusCode}` };
  } catch (err) {
    return { ok: false, latencyMs: Math.round(performance.now() - started), message: describeError(err) };
  }
}

export interface CertInfo { issuer: string; subject: string; validTo: number }

export function fetchCert(url: string, timeoutS: number): Promise<CertInfo | null> {
  return new Promise((resolve) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return resolve(null);
    }
    if (u.protocol !== 'https:') return resolve(null);
    const socket = tlsConnect({
      host: u.hostname,
      port: Number(u.port || 443),
      servername: u.hostname,
      rejectUnauthorized: false,
      timeout: timeoutS * 1000,
    });
    const done = (v: CertInfo | null) => {
      socket.destroy();
      resolve(v);
    };
    socket.once('secureConnect', () => {
      const c = socket.getPeerCertificate();
      if (!c || !c.valid_to) return done(null);
      done({
        issuer: String(c.issuer?.O ?? c.issuer?.CN ?? ''),
        subject: String(c.subject?.CN ?? u.hostname),
        validTo: Date.parse(c.valid_to),
      });
    });
    socket.once('timeout', () => done(null));
    socket.once('error', () => done(null));
  });
}

export function describeError(err: unknown): string {
  const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e?.cause?.code ?? e?.code;
  const map: Record<string, string> = {
    ECONNREFUSED: 'Connection refused',
    ENOTFOUND: 'Host not found',
    EAI_AGAIN: 'DNS lookup failed',
    ETIMEDOUT: 'Timed out',
    UND_ERR_CONNECT_TIMEOUT: 'Connection timed out',
    UND_ERR_HEADERS_TIMEOUT: 'Timed out waiting for a response',
    UND_ERR_BODY_TIMEOUT: 'Timed out reading the response',
    ECONNRESET: 'Connection reset',
    EHOSTUNREACH: 'Host unreachable',
    CERT_HAS_EXPIRED: 'TLS certificate has expired',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'Self-signed TLS certificate',
    ERR_TLS_CERT_ALTNAME_INVALID: 'TLS certificate does not match the host',
  };
  if (code && map[code]) return map[code];
  return (e?.cause?.message ?? e?.message ?? String(err)).slice(0, 300);
}
