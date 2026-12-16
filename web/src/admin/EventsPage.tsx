import { useEffect, useState } from 'react';
import { api, statusName } from '../api';
import { navigate } from '../App';

interface Ev { id: number; monitorId: number; monitorName: string; ts: number; status: number; message: string }

export function EventsPage() {
  const [events, setEvents] = useState<Ev[] | null>(null);
  useEffect(() => void api<{ events: Ev[] }>('/api/v1/events?limit=300').then((r) => setEvents(r.events)), []);
  return (
    <div className="page">
      <div className="page-head"><h1>Events</h1><span className="sub">Every time a monitor went down or came back.</span></div>
      <div className="card">
        {events && events.length === 0 && <div className="empty-state">No outages recorded yet.</div>}
        {events && events.length > 0 && (
          <table className="table">
            <thead><tr><th>When</th><th>Monitor</th><th>Change</th><th>Details</th></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/admin/monitor/${e.monitorId}`)}>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(e.ts).toLocaleString()}</td>
                  <td style={{ fontWeight: 600 }}>{e.monitorName}</td>
                  <td><span className={`pill st-${statusName(e.status)}`}><span className="dot" style={{ width: 7, height: 7 }} />{e.status === 1 ? 'Recovered' : 'Went down'}</span></td>
                  <td className="muted">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
