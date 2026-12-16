import { useEffect, useState } from 'react';
import { api, fmtPct, type PublicStatus } from './api';
import { Icon } from './icons';
import { useTheme } from './theme';

const OVERALL = {
  up: { text: 'All systems operational', cls: 'st-up', icon: 'check' as const },
  degraded: { text: 'Some services are having problems', cls: 'st-pending', icon: 'alert' as const },
  down: { text: 'Major outage', cls: 'st-down', icon: 'alert' as const },
  unknown: { text: 'Waiting for the first checks', cls: 'st-unknown', icon: 'pulse' as const },
};

const dayColor = (v: number | null) => (v === null ? 'empty' : v >= 99.5 ? 'st-up' : v >= 95 ? 'st-pending' : 'st-down');

export function StatusPage() {
  const [data, setData] = useState<PublicStatus | null>(null);
  const [error, setError] = useState('');
  const [theme, setTheme] = useTheme();

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<PublicStatus>('/api/v1/public/status')
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError('');
          document.title = d.title;
        })
        .catch(() => alive && setError('Could not load status. Retrying…'));
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const dark =
    theme.variant === 'slate' || theme.variant === 'oled' || theme.mode === 'dark' ||
    (theme.mode === 'system' && theme.variant !== 'sepia' && matchMedia('(prefers-color-scheme: dark)').matches);
  const o = OVERALL[data?.overall ?? 'unknown'];

  return (
    <div className="status-page">
      <header className="sp-head">
        <div className="brand">
          <span className="brand-mark"><Icon name="pulse" size={17} /></span>
          <span>{data?.title ?? 'Service status'}</span>
        </div>
        <div className="spacer" />
        <button className="icon-btn" title="Switch light or dark" onClick={() => setTheme({ mode: dark ? 'light' : 'dark', variant: 'default' })}>
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </header>

      <main className="sp-main">
        {data?.description && <p className="sp-desc">{data.description}</p>}

        <section className={`sp-banner ${o.cls}`}>
          <span className="sp-banner-ic"><Icon name={o.icon} size={20} /></span>
          <div>
            <div className="sp-banner-title">{o.text}</div>
            {data && <div className="muted">Updated {new Date(data.updatedAt).toLocaleTimeString()}</div>}
          </div>
        </section>

        {error && <div className="error-text">{error}</div>}

        {data?.groups.map((g) => (
          <section key={g.name || '_'} className="card sp-group">
            {g.name && <h2 className="sp-group-title">{g.name}</h2>}
            {g.monitors.map((m, i) => (
              <div key={m.id} className="sp-row" style={{ animationDelay: `${i * 30}ms` }}>
                <div className="sp-row-top">
                  <span className={`dot st-${m.status} ${m.status === 'up' ? 'live' : ''}`} />
                  <span className="sp-name">{m.name}</span>
                  <span className="spacer" />
                  {m.latencyMs != null && <span className="pill">{m.latencyMs} ms</span>}
                  <span className="sp-pct">{fmtPct(m.uptime90d)}</span>
                </div>
                <div className="beats sp-days" aria-label={`Daily uptime for ${m.name}, last 90 days`}>
                  {m.days.map((d, k) => (
                    <i key={k} className={dayColor(d)} title={d === null ? 'No data' : `${d}% uptime`} />
                  ))}
                </div>
                <div className="sp-axis muted"><span>90 days ago</span><span>Today</span></div>
              </div>
            ))}
          </section>
        ))}

        {data && data.groups.length === 0 && (
          <div className="card empty-state">
            <span className="hero"><Icon name="pulse" size={28} /></span>
            <div>No public monitors yet.</div>
          </div>
        )}

        {data && data.events.length > 0 && (
          <section className="card sp-group">
            <h2 className="sp-group-title">Recent events</h2>
            {data.events.map((e, i) => (
              <div key={i} className="sp-event">
                <span className={`dot st-${e.status}`} />
                <span><b>{e.monitor}</b> {e.status === 'up' ? 'recovered' : e.status === 'down' ? 'went down' : e.status}</span>
                <span className="spacer" />
                <span className="muted">{new Date(e.ts).toLocaleString()}</span>
              </div>
            ))}
          </section>
        )}
      </main>

      <footer className="sp-foot muted">
        {data?.footer && <span>{data.footer} · </span>}
        Powered by Vigilo · <a href="/admin">Sign in</a>
      </footer>
    </div>
  );
}
