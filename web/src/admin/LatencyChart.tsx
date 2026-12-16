import type { Heartbeat } from '../api';

/** Response time over the recent checks; red bands mark failed checks. */
export function LatencyChart({ beats }: { beats: Heartbeat[] }) {
  const W = 640, H = 160, L = 38, R = 8, T = 10, B = 22;
  if (beats.length < 2) return <div className="muted" style={{ padding: '30px 0', textAlign: 'center' }}>Not enough checks yet for a chart.</div>;
  const t0 = beats[0].ts, t1 = beats[beats.length - 1].ts;
  const vals = beats.map((b) => b.latencyMs ?? 0);
  const max = Math.max(10, ...vals) * 1.15;
  const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const ok = beats.filter((b) => b.status === 1 && b.latencyMs !== null);
  const line = ok.map((b, i) => `${i ? 'L' : 'M'}${x(b.ts).toFixed(1)} ${y(b.latencyMs!).toFixed(1)}`).join('');
  const area = ok.length ? `${line}L${x(ok[ok.length - 1].ts).toFixed(1)} ${H - B}L${x(ok[0].ts).toFixed(1)} ${H - B}Z` : '';
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const fmt = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const slot = (W - L - R) / beats.length;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Response time chart">
      {ticks.map((v) => (
        <g key={v}>
          <line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
          <text x={L - 6} y={y(v) + 3} textAnchor="end">{v}</text>
        </g>
      ))}
      {beats.filter((b) => b.status === 0).map((b, i) => (
        <rect key={i} className="down" x={x(b.ts) - Math.max(2, slot / 2)} y={T} width={Math.max(4, slot)} height={H - T - B} />
      ))}
      <path className="area" d={area} />
      <path className="line" d={line} />
      <text x={L} y={H - 6}>{fmt(t0)}</text>
      <text x={W - R} y={H - 6} textAnchor="end">{fmt(t1)}</text>
    </svg>
  );
}
