import { useState } from 'react';
import { api, ApiError, type Monitor, type MonitorType } from '../api';
import { Icon } from '../icons';
import { Dialog, useToast } from '../ui';
import { TYPES } from './types';

interface Props { monitor?: Monitor; groups: string[]; onClose: () => void; onSaved: (m: Monitor) => void }

export function MonitorEditor({ monitor, groups, onClose, onSaved }: Props) {
  const toast = useToast();
  const [type, setType] = useState<MonitorType>(monitor?.type ?? 'http');
  const [name, setName] = useState(monitor?.name ?? '');
  const [cfg, setCfg] = useState<Record<string, any>>(monitor?.config ?? {});
  const [intervalS, setIntervalS] = useState(monitor?.intervalS ?? 60);
  const [retries, setRetries] = useState(monitor?.retries ?? 1);
  const [timeoutS, setTimeoutS] = useState(monitor?.timeoutS ?? 10);
  const [group, setGroup] = useState(monitor?.group ?? '');
  const [isPublic, setPublic] = useState(monitor?.public ?? true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const set = (k: string, v: unknown) => setCfg((c) => ({ ...c, [k]: v }));
  const text = (k: string, label: string, placeholder = '', hint?: string) => (
    <div className="field">
      <label>{label}</label>
      <input className="input" value={cfg[k] ?? ''} placeholder={placeholder} onChange={(e) => set(k, e.target.value)} />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );

  async function save() {
    setSaving(true);
    setErrors([]);
    const body = { name, type, config: cfg, intervalS, retries, timeoutS, group, public: isPublic };
    try {
      const m = monitor
        ? await api<Monitor>(`/api/v1/monitors/${monitor.id}`, { method: 'PATCH', body })
        : await api<Monitor>('/api/v1/monitors', { body });
      toast(monitor ? 'Monitor saved' : 'Monitor added');
      onSaved(m);
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.details ?? [err.message]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      wide
      title={monitor ? `Edit ${monitor.name}` : 'Add monitor'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : monitor ? 'Save' : 'Add monitor'}</button>
        </>
      }
    >
      <div className="types">
        {TYPES.map((t) => (
          <button key={t.type} className={`type-btn ${type === t.type ? 'on' : ''}`} onClick={() => setType(t.type)} style={{ ['--c' as string]: t.color }}>
            <span className="tile"><Icon name={t.icon} /></span>
            <span className="t">{t.label}</span>
            <span className="d">{t.desc}</span>
          </button>
        ))}
      </div>

      <div className="grid2">
        <div className="field">
          <label>Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Plex" autoFocus />
        </div>
        <div className="field">
          <label>Group</label>
          <input className="input" list="groups" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Media, Websites…" />
          <datalist id="groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
        </div>
      </div>

      {(type === 'http' || type === 'keyword') && (
        <>
          {text('url', 'URL', 'https://plex.lumavault.net')}
          {type === 'keyword' && (
            <div className="grid2">
              {text('keyword', 'Keyword', 'Welcome')}
              <label className="check" style={{ alignSelf: 'end', height: 34 }}>
                <input type="checkbox" checked={!!cfg.invertKeyword} onChange={(e) => set('invertKeyword', e.target.checked)} />
                Alert if the keyword IS found
              </label>
            </div>
          )}
          <div className="grid2">
            {text('expectedStatus', 'Accepted status codes', '200-299', 'Ranges and lists, e.g. 200-299, 301, 401')}
            <div className="field">
              <label>Method</label>
              <select className="input" value={cfg.method ?? 'GET'} onChange={(e) => set('method', e.target.value)}>
                {['GET', 'HEAD', 'POST', 'PUT', 'OPTIONS'].map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={!!cfg.ignoreTls} onChange={(e) => set('ignoreTls', e.target.checked)} />
            Ignore TLS certificate errors (self-signed certificates on your LAN)
          </label>
        </>
      )}
      {type === 'tcp' && (
        <div className="grid2">
          {text('host', 'Host', '192.168.1.10')}
          <div className="field">
            <label>Port</label>
            <input className="input" type="number" value={cfg.port ?? ''} onChange={(e) => set('port', Number(e.target.value))} placeholder="32400" />
          </div>
        </div>
      )}
      {type === 'ping' && text('host', 'Host', '192.168.1.1')}
      {type === 'dns' && (
        <>
          <div className="grid2">
            {text('hostname', 'Hostname', 'lumavault.net')}
            <div className="field">
              <label>Record type</label>
              <select className="input" value={cfg.recordType ?? 'A'} onChange={(e) => set('recordType', e.target.value)}>
                {['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA'].map((m) => <option key={m}>{m}</option>)}
              </select>
            </div>
          </div>
          <div className="grid2">
            {text('resolver', 'DNS server (optional)', '1.1.1.1')}
            {text('expected', 'Expected value (optional)', '203.0.113.7')}
          </div>
        </>
      )}
      {type === 'docker' && text('container', 'Container name', 'plex', 'The name shown on the Unraid Docker tab. Needs the Docker socket mounted.')}
      {type === 'push' && (
        <div className="muted">After saving you get a URL. Call it from a script or cron job; if it goes quiet for longer than the interval, the monitor goes down.</div>
      )}

      <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <div className="field">
          <label>Check every (seconds)</label>
          <input className="input" type="number" min={10} value={intervalS} onChange={(e) => setIntervalS(Number(e.target.value))} />
        </div>
        <div className="field">
          <label>Retries before down</label>
          <input className="input" type="number" min={0} max={10} value={retries} onChange={(e) => setRetries(Number(e.target.value))} />
        </div>
        <div className="field">
          <label>Timeout (seconds)</label>
          <input className="input" type="number" min={1} max={120} value={timeoutS} onChange={(e) => setTimeoutS(Number(e.target.value))} />
        </div>
      </div>

      <label className="check">
        <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
        Show on the public status page and in embeds
      </label>

      {errors.length > 0 && (
        <div className="error-text">{errors.map((e) => <div key={e}>{e}</div>)}</div>
      )}
    </Dialog>
  );
}
