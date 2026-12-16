import type { IconName } from '../icons';
import type { Monitor, MonitorType } from '../api';

export const TYPES: { type: MonitorType; label: string; desc: string; icon: IconName; color: string }[] = [
  { type: 'http', label: 'Website', desc: 'HTTP(S) status code', icon: 'globe', color: 'var(--c-blue)' },
  { type: 'keyword', label: 'Keyword', desc: 'Page contains text', icon: 'text', color: 'var(--c-violet)' },
  { type: 'docker', label: 'Container', desc: 'Docker / Unraid app', icon: 'box', color: 'var(--c-teal)' },
  { type: 'tcp', label: 'TCP port', desc: 'Port is open', icon: 'plug', color: 'var(--c-orange)' },
  { type: 'ping', label: 'Ping', desc: 'Host answers ping', icon: 'radar', color: 'var(--c-green)' },
  { type: 'dns', label: 'DNS', desc: 'Record resolves', icon: 'dns', color: 'var(--c-cyan)' },
  { type: 'push', label: 'Push', desc: 'Script calls in', icon: 'bell', color: 'var(--c-pink)' },
];

export const typeInfo = (t: MonitorType) => TYPES.find((x) => x.type === t) ?? TYPES[0];

export function targetOf(m: Pick<Monitor, 'type' | 'config'>): string {
  const c = m.config;
  switch (m.type) {
    case 'http':
    case 'keyword': return c.url;
    case 'tcp': return `${c.host}:${c.port}`;
    case 'ping': return c.host;
    case 'dns': return `${c.recordType ?? 'A'} ${c.hostname}`;
    case 'docker': return `container ${c.container}`;
    case 'push': return 'waits for pushes';
  }
}
