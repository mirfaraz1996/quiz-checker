import { useEffect, useState } from 'preact/hooks';

/** True shortly after mounting, so bars can grow from zero. */
export function useGrown() {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGrown(true), 60);
    return () => clearTimeout(t);
  }, []);
  return grown;
}

export function Histogram({ bins, passPercent }: { bins: number[]; passPercent: number }) {
  const grown = useGrown();
  const max = Math.max(1, ...bins);
  return (
    <div class="histogram" role="img" aria-label={bins.map((n, i) => `${n} students scored ${i * 20} to ${i * 20 + 20} percent`).join(', ')}>
      {bins.map((n, i) => (
        <div key={i}>
          <b>{n}</b>
          <span class={i * 20 + 20 <= passPercent ? 'low' : ''} style={{ height: grown ? `${Math.max(n ? 6 : 2, (n / max) * 100)}%` : '2%', transitionDelay: `${i * 50}ms` }} />
          <small>{i * 20}–{i * 20 + 20}%</small>
        </div>
      ))}
    </div>
  );
}

/** A line of percentages over time. */
export function Trend({ points, passPercent }: { points: { label: string; value: number }[]; passPercent: number }) {
  const W = 320, H = 150, left = 30, right = 14, top = 14, bottom = 24;
  const x = (i: number) => (points.length === 1 ? (W + left - right) / 2 : left + (i * (W - left - right)) / (points.length - 1));
  const y = (v: number) => top + (1 - v / 100) * (H - top - bottom);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  // Long series: label only some points so they do not collide.
  const every = Math.ceil(points.length / 6);
  return (
    <svg class="trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={points.map((p) => `${p.label}: ${Math.round(p.value)} percent`).join(', ')}>
      {[0, 50, 100].map((v) => (
        <g key={v}>
          <line x1={left} x2={W - right} y1={y(v)} y2={y(v)} class="grid" />
          <text x={left - 6} y={y(v) + 3} text-anchor="end">{v}</text>
        </g>
      ))}
      <line x1={left} x2={W - right} y1={y(passPercent)} y2={y(passPercent)} class="pass" />
      {points.length > 1 && <path class="area" d={`${line}L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} />}
      {points.length > 1 && <path key={line} class="line" d={line} pathLength={1} />}
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.value)} r={4.5} />
          {(points.length - 1 - i) % every === 0 && (
            <text x={x(i)} y={H - 7} text-anchor={points.length > 1 && i === points.length - 1 ? 'end' : 'middle'}>{p.label}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function Bar({ percent, tone, delay = 0 }: { percent: number; tone?: string; delay?: number }) {
  const grown = useGrown();
  return (
    <div class={`bar-track ${tone ?? ''}`}>
      <span style={{ width: grown ? `${percent}%` : 0, transitionDelay: `${delay}ms` }} />
    </div>
  );
}
