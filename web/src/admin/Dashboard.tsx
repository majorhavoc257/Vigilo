import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmtMs, fmtPct, statusName, timeAgo, type Heartbeat, type Monitor } from '../api';
import { Icon } from '../icons';
import { Beats, CopyBox, useToast } from '../ui';
import { navigate } from '../App';
import { DockerImport } from './DockerImport';
import { LatencyChart } from './LatencyChart';
import { MonitorEditor } from './MonitorEditor';
import { targetOf, typeInfo } from './types';

type M = Monitor & { recent?: number[] };

export function Dashboard({ selectedId, canWrite }: { selectedId?: number; canWrite: boolean }) {
  const [monitors, setMonitors] = useState<M[] | null>(null);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Monitor | 'new' | null>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => api<{ monitors: M[] }>('/api/v1/monitors?beats=40').then((r) => setMonitors(r.monitors)), []);
  useEffect(() => void load(), [load]);

  // Live: refresh at most every 2 seconds while beats stream in.
  const pending = useRef<number | null>(null);
  useEffect(() => {
    const es = new EventSource('/api/v1/stream');
    es.addEventListener('beat', () => {
      if (pending.current) return;
      pending.current = window.setTimeout(() => {
        pending.current = null;
        void load();
      }, 2000);
    });
    return () => es.close();
  }, [load]);

  const groups = useMemo(() => [...new Set((monitors ?? []).map((m) => m.group).filter(Boolean))], [monitors]);
  const filtered = (monitors ?? []).filter((m) => !q || `${m.name} ${m.group} ${targetOf(m)}`.toLowerCase().includes(q.toLowerCase()));
  const selected = monitors?.find((m) => m.id === selectedId) ?? (selectedId === undefined ? filtered[0] : undefined);

  const count = (s: number) => (monitors ?? []).filter((m) => m.active && m.status === s).length;
  const paused = (monitors ?? []).filter((m) => !m.active).length;

  const grouped: [string, M[]][] = [];
  for (const m of filtered) {
    const g = grouped.find(([n]) => n === m.group);
    if (g) g[1].push(m);
    else grouped.push([m.group, [m]]);
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Monitors</h1>
        <span className="spacer" />
        {canWrite && (
          <>
            <button className="btn" onClick={() => setImporting(true)}><Icon name="box" size={16} /> Add Unraid apps</button>
            <button className="btn primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} /> Add monitor</button>
          </>
        )}
      </div>

      <div className="tiles">
        <Stat label="Up" value={count(1)} cls="st-up" icon="check" />
        <Stat label="Down" value={count(0)} cls="st-down" icon="alert" />
        <Stat label="Pending" value={count(2)} cls="st-pending" icon="refresh" />
        <Stat label="Paused" value={paused} cls="st-paused" icon="pause" />
      </div>

      {monitors && monitors.length === 0 ? (
        <div className="card empty-state">
          <span className="hero"><Icon name="pulse" size={28} /></span>
          <div style={{ fontSize: 15, color: 'var(--text)', fontWeight: 600 }}>Nothing is being watched yet</div>
          <div>Add your Unraid apps in one go, or add a website, port or DNS record.</div>
          {canWrite && (
            <div className="row-gap" style={{ justifyContent: 'center', marginTop: 6 }}>
              <button className="btn" onClick={() => setImporting(true)}><Icon name="box" size={16} /> Add Unraid apps</button>
              <button className="btn primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} /> Add monitor</button>
            </div>
          )}
        </div>
      ) : (
        <div className="dash">
          <div className="card mlist">
            <div className="mlist-tools">
              <div className="filter"><Icon name="search" size={15} /><input placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            </div>
            {grouped.map(([g, list]) => (
              <div key={g || '_'}>
                {g && <div className="mgroup">{g}</div>}
                {list.map((m, i) => {
                  const st = statusName(m.status, m.active);
                  return (
                    <div key={m.id} className={`mrow ${selected?.id === m.id ? 'sel' : ''}`} style={{ animationDelay: `${i * 14}ms` }} onClick={() => navigate(`/admin/monitor/${m.id}`)}>
                      <span className={`dot st-${st} ${st === 'up' ? 'live' : ''}`} />
                      <span className="name">{m.name}</span>
                      <span className="pct">{fmtPct(m.uptime.h24)}</span>
                      <Beats statuses={m.recent ?? []} slots={40} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {selected && <Detail key={selected.id} m={selected} canWrite={canWrite} onEdit={() => setEditing(selected)} onChanged={load} />}
        </div>
      )}

      {editing && (
        <MonitorEditor
          monitor={editing === 'new' ? undefined : editing}
          groups={groups}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            setEditing(null);
            void load();
            navigate(`/admin/monitor/${m.id}`);
          }}
        />
      )}
      {importing && <DockerImport onClose={() => setImporting(false)} onDone={() => { setImporting(false); void load(); }} />}
    </div>
  );
}

function Stat({ label, value, cls, icon }: { label: string; value: number; cls: string; icon: 'check' | 'alert' | 'refresh' | 'pause' }) {
  return (
    <div className={`card stat ${cls}`}>
      <span className="tile" style={{ ['--c' as string]: 'var(--dot)' }}><Icon name={icon} /></span>
      <div><div className="num">{value}</div><div className="lbl">{label}</div></div>
    </div>
  );
}

function Detail({ m, canWrite, onEdit, onChanged }: { m: M; canWrite: boolean; onEdit: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [beats, setBeats] = useState<Heartbeat[]>([]);
  const st = statusName(m.status, m.active);
  const t = typeInfo(m.type);

  useEffect(() => {
    api<{ heartbeats: Heartbeat[] }>(`/api/v1/monitors/${m.id}/heartbeats?limit=200`).then((r) => setBeats(r.heartbeats));
  }, [m.id, m.lastCheck?.ts]);

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      onChanged();
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  const certDays = m.cert ? Math.floor((m.cert.validTo - Date.now()) / 86_400_000) : null;
  const origin = location.origin;
  const events = beats.filter((b, i) => i > 0 && b.status !== 2 && beats.slice(0, i).reverse().find((x) => x.status !== 2)?.status !== b.status).reverse().slice(0, 8);

  return (
    <div className="card detail">
      <div className="detail-head">
        <span className="tile" style={{ ['--c' as string]: t.color, width: 40, height: 40, borderRadius: 11 }}><Icon name={t.icon} size={20} /></span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2>{m.name}</h2>
          <div className="target">{t.label} · {targetOf(m)}</div>
        </div>
        {canWrite && (
          <div className="row-gap">
            <button className="btn small" onClick={() => act(() => api(`/api/v1/monitors/${m.id}/check`, { method: 'POST' }), 'Checked')}><Icon name="refresh" size={14} /> Check now</button>
            <button className="btn small" onClick={() => act(() => api(`/api/v1/monitors/${m.id}`, { method: 'PATCH', body: { active: !m.active } }), m.active ? 'Paused' : 'Resumed')}>
              <Icon name={m.active ? 'pause' : 'play'} size={14} /> {m.active ? 'Pause' : 'Resume'}
            </button>
            <button className="btn small" onClick={onEdit}><Icon name="edit" size={14} /> Edit</button>
            <button className="btn small danger" onClick={() => confirm(`Delete ${m.name} and its history?`) && act(async () => { await api(`/api/v1/monitors/${m.id}`, { method: 'DELETE' }); navigate('/admin'); }, 'Deleted')}>
              <Icon name="trash" size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="kv">
        <div className={`st-${st}`}><div className="k">Status</div><div className="v row-gap"><span className="dot" />{st[0].toUpperCase() + st.slice(1)}</div></div>
        <div><div className="k">Response</div><div className="v">{fmtMs(m.lastCheck?.latencyMs)}</div></div>
        <div><div className="k">Avg 24h</div><div className="v">{fmtMs(m.uptime.avgLatency24h)}</div></div>
        <div><div className="k">Uptime 24h</div><div className="v">{fmtPct(m.uptime.h24)}</div></div>
        <div><div className="k">Uptime 30d</div><div className="v">{fmtPct(m.uptime.d30)}</div></div>
        {certDays !== null && (
          <div className={certDays < 14 ? 'st-pending' : ''}><div className="k">Certificate</div><div className="v" style={{ color: certDays < 14 ? 'var(--warn)' : undefined }}>{certDays} days</div></div>
        )}
      </div>

      {m.lastCheck && <div className="muted">Last check {timeAgo(m.lastCheck.ts)}: {m.lastCheck.message}</div>}

      <div>
        <h3 className="section-title">Response time</h3>
        <LatencyChart beats={beats} />
      </div>

      {events.length > 0 && (
        <div>
          <h3 className="section-title">Changes</h3>
          <table className="table">
            <tbody>
              {events.map((e) => (
                <tr key={e.ts}>
                  <td style={{ width: 110 }}><span className={`pill st-${statusName(e.status)}`}><span className="dot" style={{ width: 7, height: 7 }} />{statusName(e.status)}</span></td>
                  <td>{e.message}</td>
                  <td className="muted" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{new Date(e.ts).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {m.pushUrl && <CopyBox label="Push URL (call this from your script or cron job)" text={`curl -fsS "${m.pushUrl}?status=up&msg=OK"`} />}

      {m.public && (
        <div>
          <h3 className="section-title">Put it on another site</h3>
          <div className="row-gap" style={{ marginBottom: 8 }}>
            <img src={`/badge/${m.id}/status.svg`} alt="status badge" />
            <img src={`/badge/${m.id}/uptime.svg?window=30d`} alt="uptime badge" />
          </div>
          <CopyBox text={`<img src="${origin}/badge/${m.id}/status.svg" alt="${m.name} status">`} />
        </div>
      )}
    </div>
  );
}
