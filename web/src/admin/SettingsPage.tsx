import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Icon } from '../icons';
import { useToast } from '../ui';
import { useTheme, type Accent, type Mode, type Variant } from '../theme';
import type { User } from './Admin';

const VARIANTS: { v: Variant; label: string; bg: string }[] = [
  { v: 'default', label: 'Default', bg: 'linear-gradient(135deg,#f6f6f7 50%,#1a1c20 50%)' },
  { v: 'sepia', label: 'Sepia', bg: '#f3ebdd' },
  { v: 'slate', label: 'Slate', bg: '#151a23' },
  { v: 'oled', label: 'OLED', bg: '#000' },
];
const ACCENTS: { a: Accent; color: string }[] = [
  { a: 'blue', color: '#2f6fec' }, { a: 'violet', color: '#7c5cff' }, { a: 'teal', color: '#0d9488' }, { a: 'pink', color: '#d6409f' }, { a: 'orange', color: '#ea7a0c' },
];

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
    <h3 className="section-title" style={{ margin: 0 }}>{title}</h3>
    {children}
  </div>
);

export function SettingsPage({ user, onAuthChange }: { user: User; onAuthChange: () => void }) {
  const toast = useToast();
  const [theme, setTheme] = useTheme();
  const isAdmin = user.role === 'admin';

  return (
    <div className="page">
      <div className="page-head"><h1>Settings</h1></div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Card title="Appearance">
            <div className="seg">
              {(['system', 'light', 'dark'] as Mode[]).map((m) => (
                <button key={m} className={theme.mode === m ? 'on' : ''} onClick={() => setTheme({ mode: m })}>{m[0].toUpperCase() + m.slice(1)}</button>
              ))}
            </div>
            <div className="theme-cards" role="radiogroup">
              {VARIANTS.map((v) => (
                <div key={v.v} className="theme-card" role="radio" aria-checked={theme.variant === v.v} tabIndex={0} onClick={() => setTheme({ variant: v.v })}>
                  <div className="sw" style={{ background: v.bg }} />{v.label}
                </div>
              ))}
            </div>
            <div className="swatches">
              {ACCENTS.map((a) => (
                <button key={a.a} className={`swatch ${theme.accent === a.a ? 'on' : ''}`} style={{ background: a.color }} aria-label={a.a} onClick={() => setTheme({ accent: a.a })} />
              ))}
            </div>
          </Card>
          <PasswordCard />
          <TwoFactorCard user={user} onChange={onAuthChange} />
        </div>
        {isAdmin && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <GeneralCard onSaved={() => toast('Settings saved')} />
            <UsersCard me={user} />
          </div>
        )}
      </div>
    </div>
  );

}

function PasswordCard() {
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState('');
  return (
    <Card title="Password">
      <div className="field"><label>Current password</label><input className="input" type="password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
      <div className="field"><label>New password</label><input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} /></div>
      {err && <div className="error-text">{err}</div>}
      <div><button className="btn" onClick={() => api('/api/v1/auth/password', { body: { current: cur, next } }).then(() => { toast('Password changed'); setCur(''); setNext(''); setErr(''); }, (e: ApiError) => setErr(e.message))}>Change password</button></div>
    </Card>
  );
}

function TwoFactorCard({ user, onChange }: { user: User; onChange: () => void }) {
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  return (
    <Card title="Two-factor sign-in">
      {user.totpEnabled ? (
        <>
          <div className="row-gap"><span className="tile" style={{ ['--c' as string]: 'var(--ok)' }}><Icon name="shield" /></span>On. Sign-in asks for a code from your authenticator app.</div>
          <div className="row-gap">
            <input className="input" style={{ width: 140 }} placeholder="Current code" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn danger" onClick={() => api('/api/v1/auth/2fa/disable', { body: { code } }).then(() => { toast('Two-factor turned off'); setCode(''); onChange(); }, (e: ApiError) => setErr(e.message))}>Turn off</button>
          </div>
        </>
      ) : setup ? (
        <>
          <div className="muted">Scan this with Google Authenticator, 1Password, Authy or similar, then type the 6-digit code.</div>
          <img src={setup.qr} alt="2FA QR code" width={180} height={180} style={{ borderRadius: 8, background: '#fff', padding: 6 }} />
          <div className="mono muted">{setup.secret}</div>
          <div className="row-gap">
            <input className="input" style={{ width: 140 }} inputMode="numeric" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn primary" onClick={() => api('/api/v1/auth/2fa/enable', { body: { code } }).then(() => { toast('Two-factor is on'); setSetup(null); setCode(''); onChange(); }, (e: ApiError) => setErr(e.message))}>Turn on</button>
          </div>
        </>
      ) : (
        <div><button className="btn" onClick={() => api<{ secret: string; qr: string }>('/api/v1/auth/2fa/start', { method: 'POST' }).then(setSetup)}><Icon name="lock" size={15} /> Set up two-factor</button></div>
      )}
      {err && <div className="error-text">{err}</div>}
    </Card>
  );
}

function GeneralCard({ onSaved }: { onSaved: () => void }) {
  const [s, setS] = useState<{ publicUrl: string; retentionDays: number } | null>(null);
  useEffect(() => void api<{ publicUrl: string; retentionDays: number }>('/api/v1/settings').then(setS), []);
  if (!s) return null;
  return (
    <Card title="General">
      <div className="field">
        <label>Public address</label>
        <input className="input" value={s.publicUrl} onChange={(e) => setS({ ...s, publicUrl: e.target.value })} placeholder="https://uptime.lumavault.net" />
        <span className="hint">Used in push URLs, badges and embed code.</span>
      </div>
      <div className="field">
        <label>Keep check history for (days)</label>
        <input className="input" type="number" min={7} value={s.retentionDays} onChange={(e) => setS({ ...s, retentionDays: Number(e.target.value) })} />
      </div>
      <div><button className="btn primary" onClick={() => api('/api/v1/settings', { method: 'PATCH', body: s }).then(onSaved)}>Save</button></div>
    </Card>
  );
}

function UsersCard({ me }: { me: User }) {
  const toast = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const load = () => api<{ users: User[] }>('/api/v1/users').then((r) => setUsers(r.users));
  useEffect(() => void load(), []);
  return (
    <Card title="People">
      <div className="muted">Viewers can sign in to see every monitor, including ones hidden from the public page. They cannot change anything.</div>
      <table className="table">
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td style={{ fontWeight: 600 }}>{u.username}</td>
              <td className="muted">{u.role === 'admin' ? 'Admin' : 'Viewer'}</td>
              <td style={{ textAlign: 'right' }}>{u.id !== me.id && <button className="btn small danger" onClick={() => api(`/api/v1/users/${u.id}`, { method: 'DELETE' }).then(load)}>Remove</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row-gap">
        <input className="input" style={{ flex: 1, minWidth: 120 }} placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} />
        <input className="input" style={{ flex: 1, minWidth: 120 }} type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn" onClick={() => api('/api/v1/users', { body: { username, password, role: 'viewer' } }).then(() => { toast('Viewer added'); setUsername(''); setPassword(''); setErr(''); void load(); }, (e: ApiError) => setErr(e.message))}>
          <Icon name="user" size={15} /> Add viewer
        </button>
      </div>
      {err && <div className="error-text">{err}</div>}
    </Card>
  );
}
