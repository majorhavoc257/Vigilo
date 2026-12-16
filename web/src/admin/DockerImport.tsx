import { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon } from '../icons';
import { Dialog, useToast } from '../ui';

interface Container {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  webui?: string;
  icon?: string;
  ports: { private: number; public?: number; type: string }[];
  monitored: boolean;
}

/** Turns an Unraid WebUI template like http://[IP]:[PORT:8080]/ into a real URL. */
export function resolveWebUi(c: Container, host: string): string | undefined {
  if (!c.webui) return undefined;
  return c.webui
    .replace(/\[IP\]/gi, host)
    .replace(/\[PORT:(\d+)\]/gi, (_, p) => String(c.ports.find((x) => x.private === Number(p))?.public ?? p));
}

export function DockerImport({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [state, setState] = useState<{ available: boolean; message?: string; containers: Container[] } | null>(null);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [web, setWeb] = useState(true);
  const [host, setHost] = useState(location.hostname);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<typeof state>('/api/v1/docker/containers').then((s) => {
      setState(s);
      setPicked(Object.fromEntries((s?.containers ?? []).filter((c) => !c.monitored && c.state === 'running').map((c) => [c.name, true])));
    });
  }, []);

  const chosen = (state?.containers ?? []).filter((c) => picked[c.name]);

  async function add() {
    setBusy(true);
    let n = 0;
    for (const c of chosen) {
      const pretty = c.name.replace(/[-_]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
      await api('/api/v1/monitors', { body: { name: pretty, type: 'docker', group: 'Unraid apps', config: { container: c.name }, intervalS: 60 } });
      n++;
      const url = web ? resolveWebUi(c, host) : undefined;
      if (url) {
        await api('/api/v1/monitors', { body: { name: `${pretty} web`, type: 'http', group: 'Unraid apps', config: { url, ignoreTls: true, expectedStatus: '200-399,401' }, intervalS: 60, public: false } }).catch(() => {});
        n++;
      }
    }
    setBusy(false);
    toast(`Added ${n} monitor${n === 1 ? '' : 's'}`);
    onDone();
  }

  return (
    <Dialog
      wide
      title={<><span className="tile" style={{ ['--c' as string]: 'var(--c-teal)' }}><Icon name="box" /></span> Add Unraid apps</>}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!chosen.length || busy} onClick={add}>
            {busy ? 'Adding…' : `Add ${chosen.length} app${chosen.length === 1 ? '' : 's'}`}
          </button>
        </>
      }
    >
      {!state && <div className="muted">Looking for containers…</div>}
      {state && !state.available && (
        <div className="card" style={{ padding: 14 }}>
          <b>Docker is not connected.</b>
          <div className="muted" style={{ marginTop: 6 }}>
            In the Vigilo container settings on Unraid, map <code>/var/run/docker.sock</code> to <code>/var/run/docker.sock</code> (read only), then restart Vigilo.
          </div>
        </div>
      )}
      {state?.available && (
        <>
          <div className="row-gap">
            <label className="check">
              <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} />
              Also watch each app's web page (from its Unraid WebUI link) at
            </label>
            <input className="input" style={{ width: 180 }} value={host} onChange={(e) => setHost(e.target.value)} placeholder="Unraid server IP" />
          </div>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 30 }}>
                  <input type="checkbox" checked={chosen.length > 0 && chosen.length === state.containers.filter((c) => !c.monitored).length}
                    onChange={(e) => setPicked(Object.fromEntries(state.containers.filter((c) => !c.monitored).map((c) => [c.name, e.target.checked])))} />
                </th>
                <th>App</th>
                <th>State</th>
                <th>Web UI</th>
              </tr>
            </thead>
            <tbody>
              {state.containers.map((c) => (
                <tr key={c.id} style={{ opacity: c.monitored ? 0.55 : 1 }}>
                  <td><input type="checkbox" disabled={c.monitored} checked={!!picked[c.name]} onChange={(e) => setPicked((p) => ({ ...p, [c.name]: e.target.checked }))} /></td>
                  <td>
                    <div className="row-gap" style={{ flexWrap: 'nowrap' }}>
                      {c.icon ? <img src={c.icon} alt="" width={24} height={24} style={{ borderRadius: 6 }} /> : <span className="tile" style={{ ['--c' as string]: 'var(--c-slate)', width: 24, height: 24 }}><Icon name="box" size={14} /></span>}
                      <div>
                        <div style={{ fontWeight: 600 }}>{c.name}</div>
                        <div className="muted" style={{ fontSize: 11.5 }}>{c.image}</div>
                      </div>
                    </div>
                  </td>
                  <td><span className={`pill`}><span className={`dot st-${c.state === 'running' ? 'up' : 'down'}`} style={{ width: 7, height: 7 }} />{c.monitored ? 'already watched' : c.state}</span></td>
                  <td className="muted" style={{ fontSize: 12, wordBreak: 'break-all' }}>{resolveWebUi(c, host) ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Dialog>
  );
}
