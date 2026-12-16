import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { Icon, type IconName } from '../icons';
import { navigate } from '../App';
import { ToastProvider } from '../ui';
import { useTheme } from '../theme';
import { Dashboard } from './Dashboard';
import { EventsPage } from './EventsPage';
import { StatusSettings } from './StatusSettings';
import { ApiPage } from './ApiPage';
import { SettingsPage } from './SettingsPage';

export interface User { id: number; username: string; role: string; totpEnabled: boolean }
interface AuthState { needsSetup: boolean; user: User | null }

export function Admin({ path }: { path: string }) {
  useTheme(); // applies the saved theme
  const [auth, setAuth] = useState<AuthState | null>(null);
  const refresh = () => api<AuthState>('/api/v1/auth/state').then(setAuth);
  useEffect(() => void refresh(), []);

  if (!auth) return null;
  return (
    <ToastProvider>
      {auth.needsSetup ? <AuthForm setup onDone={refresh} /> : !auth.user ? <AuthForm onDone={refresh} /> : <Shell path={path} user={auth.user} onAuthChange={refresh} />}
    </ToastProvider>
  );
}

function AuthForm({ setup, onDone }: { setup?: boolean; onDone: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(setup ? '/api/v1/auth/setup' : '/api/v1/auth/login', { body: { username, password, code: code || undefined } });
      onDone();
    } catch (err) {
      const a = err as ApiError;
      if (a.code === 'totp_required') setNeedCode(true);
      else setError(a.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth">
      <form className="card auth-card" onSubmit={submit}>
        <div className="brand"><span className="brand-mark"><Icon name="pulse" size={17} /></span>Vigilo</div>
        <h1>{setup ? 'Create your admin account' : 'Sign in'}</h1>
        {setup && <div className="muted">This is the first run. The account you make now controls everything.</div>}
        <div className="field"><label>Username</label><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" /></div>
        <div className="field"><label>Password</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={setup ? 'new-password' : 'current-password'} />{setup && <span className="hint">At least 8 characters.</span>}</div>
        {needCode && <div className="field"><label>Code from your authenticator app</label><input className="input" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} autoFocus autoComplete="one-time-code" /></div>}
        {error && <div className="error-text">{error}</div>}
        <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : setup ? 'Create account' : 'Sign in'}</button>
        <a href="/" className="muted" style={{ textAlign: 'center', fontSize: 12 }}>View the public status page</a>
      </form>
    </div>
  );
}

const NAV: { path: string; label: string; icon: IconName; c: string; admin?: boolean }[] = [
  { path: '/admin', label: 'Monitors', icon: 'pulse', c: 'var(--c-blue)' },
  { path: '/admin/events', label: 'Events', icon: 'list', c: 'var(--c-orange)' },
  { path: '/admin/status-page', label: 'Status page', icon: 'globe', c: 'var(--c-green)', admin: true },
  { path: '/admin/api', label: 'API & embeds', icon: 'code', c: 'var(--c-violet)', admin: true },
  { path: '/admin/settings', label: 'Settings', icon: 'settings', c: 'var(--c-slate)' },
];

function Shell({ path, user, onAuthChange }: { path: string; user: User; onAuthChange: () => void }) {
  const isAdmin = user.role === 'admin';
  const active = (p: string) => (p === '/admin' ? path === '/admin' || path.startsWith('/admin/monitor') : path.startsWith(p));
  const monitorId = /^\/admin\/monitor\/(\d+)/.exec(path)?.[1];

  let page;
  if (path.startsWith('/admin/events')) page = <EventsPage />;
  else if (path.startsWith('/admin/status-page') && isAdmin) page = <StatusSettings />;
  else if (path.startsWith('/admin/api') && isAdmin) page = <ApiPage />;
  else if (path.startsWith('/admin/settings')) page = <SettingsPage user={user} onAuthChange={onAuthChange} />;
  else page = <Dashboard selectedId={monitorId ? Number(monitorId) : undefined} canWrite={isAdmin} />;

  return (
    <div className="shell">
      <nav className="side">
        <div className="brand"><span className="brand-mark"><Icon name="pulse" size={17} /></span>Vigilo</div>
        {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
          <a key={n.path} href={n.path} className={`side-item ${active(n.path) ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); navigate(n.path); }}>
            <span className="side-ic" style={{ ['--c' as string]: n.c }}><Icon name={n.icon} size={16} /></span>
            <span className="lbl">{n.label}</span>
          </a>
        ))}
        <div className="side-foot">
          <a className="side-item" href="/" target="_blank" rel="noreferrer">
            <span className="side-ic"><Icon name="external" size={16} /></span><span className="lbl">Public page</span>
          </a>
          <button className="side-item" onClick={() => api('/api/v1/auth/logout', { method: 'POST' }).then(onAuthChange)}>
            <span className="side-ic"><Icon name="logout" size={16} /></span><span className="lbl">Sign out {user.username}</span>
          </button>
        </div>
      </nav>
      <main className="content">{page}</main>
    </div>
  );
}
