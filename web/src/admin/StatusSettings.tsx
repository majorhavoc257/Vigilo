import { useEffect, useState } from 'react';
import { api, type Monitor } from '../api';
import { useToast } from '../ui';

interface SP { title: string; description: string; footer: string; showLatency: boolean; allowedOrigins: string[] }

export function StatusSettings() {
  const toast = useToast();
  const [sp, setSp] = useState<SP | null>(null);
  const [origins, setOrigins] = useState('');
  const [monitors, setMonitors] = useState<Monitor[]>([]);

  useEffect(() => {
    api<{ statusPage: SP }>('/api/v1/settings').then((s) => {
      setSp(s.statusPage);
      setOrigins(s.statusPage.allowedOrigins.join('\n'));
    });
    api<{ monitors: Monitor[] }>('/api/v1/monitors').then((r) => setMonitors(r.monitors));
  }, []);

  if (!sp) return null;
  const save = async () => {
    await api('/api/v1/settings', { method: 'PATCH', body: { statusPage: { ...sp, allowedOrigins: origins.split(/\s+/).filter(Boolean) } } });
    toast('Status page saved');
  };
  const togglePublic = async (m: Monitor) => {
    await api(`/api/v1/monitors/${m.id}`, { method: 'PATCH', body: { public: !m.public } });
    setMonitors((list) => list.map((x) => (x.id === m.id ? { ...x, public: !x.public } : x)));
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Status page</h1>
        <span className="sub">What friends and family see at your public address.</span>
        <span className="spacer" />
        <a className="btn" href="/" target="_blank" rel="noreferrer">Open it</a>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field"><label>Title</label><input className="input" value={sp.title} onChange={(e) => setSp({ ...sp, title: e.target.value })} /></div>
          <div className="field"><label>Description</label><textarea className="input" value={sp.description} onChange={(e) => setSp({ ...sp, description: e.target.value })} placeholder="Status of the lumavault apps." /></div>
          <div className="field"><label>Footer text</label><input className="input" value={sp.footer} onChange={(e) => setSp({ ...sp, footer: e.target.value })} /></div>
          <label className="check"><input type="checkbox" checked={sp.showLatency} onChange={(e) => setSp({ ...sp, showLatency: e.target.checked })} />Show response times</label>
          <div className="field">
            <label>Sites allowed to embed this status</label>
            <textarea className="input" value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder={'https://lumavault.net\nhttps://example.com'} />
            <span className="hint">One per line. Leave empty to allow any site.</span>
          </div>
        </div>
        <div className="card">
          <div className="section-title" style={{ padding: '14px 16px 4px' }}>Shown on the page</div>
          <table className="table">
            <tbody>
              {monitors.map((m) => (
                <tr key={m.id}>
                  <td><label className="check"><input type="checkbox" checked={m.public} onChange={() => togglePublic(m)} />{m.name}</label></td>
                  <td className="muted">{m.group}</td>
                </tr>
              ))}
              {monitors.length === 0 && <tr><td className="muted">No monitors yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
