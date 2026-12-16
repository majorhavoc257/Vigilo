import { request } from 'node:http';
import type { CheckResult, DockerConfig } from './types.js';
import { describeError } from './http.js';

export const DEFAULT_SOCKET = process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';

function dockerGet<T>(path: string, socketPath = DEFAULT_SOCKET, timeoutMs = 10_000): Promise<{ status: number; data: T }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: 'GET', timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode ?? 0, data: body ? JSON.parse(body) : (null as T) });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out talking to Docker')));
    req.on('error', reject);
    req.end();
  });
}

interface Inspect {
  Name: string;
  State: { Status: string; Running: boolean; Restarting: boolean; Health?: { Status: string } };
}

export async function checkDocker(cfg: DockerConfig, timeoutS: number): Promise<CheckResult> {
  const started = performance.now();
  try {
    const { status, data } = await dockerGet<Inspect>(
      `/containers/${encodeURIComponent(cfg.container)}/json`,
      cfg.socketPath,
      timeoutS * 1000,
    );
    const latencyMs = Math.round(performance.now() - started);
    if (status === 404) return { ok: false, latencyMs, message: 'Container not found' };
    if (status !== 200) return { ok: false, latencyMs, message: `Docker answered ${status}` };
    const s = data.State;
    if (!s.Running) return { ok: false, latencyMs, message: `Container is ${s.Status}` };
    if (s.Restarting) return { ok: false, latencyMs, message: 'Container is restarting' };
    const health = s.Health?.Status;
    if (health === 'unhealthy') return { ok: false, latencyMs, message: 'Health check failing' };
    return { ok: true, latencyMs, message: health ? `Running, ${health}` : 'Running' };
  } catch (err) {
    const msg = describeError(err);
    return {
      ok: false,
      message: /ENOENT|EACCES/.test(String((err as Error).message)) ? 'Cannot reach the Docker socket' : msg,
    };
  }
}

export interface DiscoveredContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  webui?: string;
  icon?: string;
  ports: { private: number; public?: number; type: string }[];
}

interface ListItem {
  Id: string;
  Names: string[];
  Image: string;
  State: string;
  Status: string;
  Labels: Record<string, string>;
  Ports: { PrivatePort: number; PublicPort?: number; Type: string }[];
}

/** Lists containers on this host, including the WebUI and icon labels that Unraid templates set. */
export async function discoverContainers(socketPath?: string): Promise<DiscoveredContainer[]> {
  const { status, data } = await dockerGet<ListItem[]>('/containers/json?all=1', socketPath);
  if (status !== 200) throw new Error(`Docker answered ${status}`);
  return data
    .map((c) => ({
      id: c.Id.slice(0, 12),
      name: (c.Names[0] ?? c.Id).replace(/^\//, ''),
      image: c.Image,
      state: c.State,
      status: c.Status,
      webui: c.Labels?.['net.unraid.docker.webui'],
      icon: c.Labels?.['net.unraid.docker.icon'],
      ports: (c.Ports ?? []).map((p) => ({ private: p.PrivatePort, public: p.PublicPort, type: p.Type })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
