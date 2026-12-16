import { useEffect, useState } from 'react';
import { api } from '../api';
import { Icon } from '../icons';
import { CopyBox, useToast } from '../ui';

interface Key { id: number; name: string; prefix: string; scopes: string[]; createdAt: number; lastUsedAt: number | null }

export function ApiPage() {
  const toast = useToast();
  const [keys, setKeys] = useState<Key[]>([]);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(false);
  const [newKey, setNewKey] = useState('');
  const load = () => api<{ keys: Key[] }>('/api/v1/keys').then((r) => setKeys(r.keys));
  useEffect(() => void load(), []);
  const origin = location.origin;

  const create = async () => {
    const r = await api<{ key: string }>('/api/v1/keys', { body: { name, scopes: write ? ['read', 'write'] : ['read'] } });
    setNewKey(r.key);
    setName('');
    void load();
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>API &amp; embeds</h1>
        <span className="sub">Put your status on other sites, or let apps like Luma Vault Control read and manage monitors.</span>
      </div>

      <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 className="section-title" style={{ margin: 0 }}>Embed on another site</h3>
        <div className="muted">Paste one of these into any web page. No key needed; only monitors marked public are shown. Limit which sites may embed on the Status page screen.</div>
        <CopyBox label="Status card" text={`<script src="${origin}/embed.js" data-style="card" async></script>`} />
        <CopyBox label="Full list with 90-day bars" text={`<script src="${origin}/embed.js" data-style="list" async></script>`} />
        <CopyBox label="One small pill (overall status)" text={`<script src="${origin}/embed.js" data-style="pill" async></script>`} />
        <CopyBox label="Whole status page in a frame" text={`<iframe src="${origin}/" style="width:100%;height:600px;border:0"></iframe>`} />
        <CopyBox label="Raw JSON (for your own design)" text={`fetch("${origin}/api/v1/public/status").then(r => r.json())`} />
      </div>

      <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="row-gap">
          <h3 className="section-title" style={{ margin: 0 }}>API keys</h3>
          <span className="spacer" />
          <a className="btn small" href="/api/v1/openapi.json" target="_blank" rel="noreferrer"><Icon name="code" size={14} /> OpenAPI spec</a>
        </div>
        <div className="row-gap">
          <input className="input" style={{ maxWidth: 260 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Key name, e.g. Luma Vault Control" />
          <label className="check"><input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />Can change monitors</label>
          <button className="btn primary" disabled={!name.trim()} onClick={create}><Icon name="key" size={15} /> Create key</button>
        </div>
        {newKey && (
          <div className="card" style={{ padding: 12, borderColor: 'var(--accent)' }}>
            <CopyBox label="Your new key. Copy it now; it will not be shown again." text={newKey} />
          </div>
        )}
        <table className="table">
          <thead><tr><th>Name</th><th>Key</th><th>Access</th><th>Last used</th><th /></tr></thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id}>
                <td style={{ fontWeight: 600 }}>{k.name}</td>
                <td className="mono">{k.prefix}…</td>
                <td>{k.scopes.includes('write') ? 'Read and write' : 'Read only'}</td>
                <td className="muted">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}</td>
                <td style={{ textAlign: 'right' }}>
                  <button className="btn small danger" onClick={() => confirm(`Revoke ${k.name}?`) && api(`/api/v1/keys/${k.id}`, { method: 'DELETE' }).then(() => { toast('Key revoked'); void load(); })}>Revoke</button>
                </td>
              </tr>
            ))}
            {keys.length === 0 && <tr><td colSpan={5} className="muted">No keys yet.</td></tr>}
          </tbody>
        </table>
        <CopyBox label="Example" text={`curl -H "Authorization: Bearer vgl_..." ${origin}/api/v1/monitors`} />
      </div>
    </div>
  );
}
