import { useState } from 'react';
import type { Snapshot } from '../../domain/types';

type Row = Snapshot['trend'][number];
const SERIES = [
  { key: 'critical', label: 'Critical' },
  { key: 'warning', label: 'Warning' },
  { key: 'info', label: 'Info' },
] as const;

const W = 640;
const H = 180;
const PAD = { l: 26, r: 8, t: 10, b: 22 };

/**
 * Stacked daily detections by severity. Status colors carry identity, a
 * legend names them, every bar has a hover tooltip, and a data table is
 * available for screen readers.
 */
export function TrendChart({ data }: { data: Row[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.critical + d.warning + d.info));
  const yMax = Math.ceil(max / 2) * 2;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / data.length;
  const bw = Math.max(4, step - 4);
  const y = (v: number) => (v / yMax) * ih;
  const ticks = [0, yMax / 2, yMax];
  const active = hover !== null ? data[hover] : null;

  return (
    <div className="trend">
      <div className="legend" aria-hidden>
        {SERIES.map((s) => <span key={s.key} className="legend__item"><i className={`legend__swatch legend__swatch--${s.key}`} />{s.label}</span>)}
      </div>
      <div className="trend__plot">
        <svg viewBox={`0 0 ${W} ${H}`} className="trend__svg" role="img" aria-label="Drift detections per day over the last 30 days, stacked by severity" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih - y(t)} y2={PAD.t + ih - y(t)} />
              <text className="chart-axis" x={PAD.l - 6} y={PAD.t + ih - y(t) + 3} textAnchor="end">{t}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.l + i * step + (step - bw) / 2;
            let acc = 0;
            return (
              <g key={d.date} className={hover !== null && hover !== i ? 'is-dim' : undefined}>
                {SERIES.map((s) => {
                  const v = d[s.key];
                  if (!v) return null;
                  const h = y(v);
                  const top = PAD.t + ih - acc - h;
                  acc += h;
                  return <rect key={s.key} className={`trend__bar trend__bar--${s.key}`} x={x} y={top + 1} width={bw} height={Math.max(0, h - 2)} rx={2} />;
                })}
                <rect className="hit" x={PAD.l + i * step} y={PAD.t} width={step} height={ih} onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
            <text key={i} className="chart-axis" x={PAD.l + i * step + step / 2} y={H - 6} textAnchor="middle">
              {new Date(data[i].date).toLocaleDateString('en', { month: 'short', day: 'numeric' })}
            </text>
          ))}
        </svg>
        {active && hover !== null && (
          <div className={`tooltip ${hover > data.length * 0.6 ? 'tooltip--left' : ''}`} data-col={hover}>
            <strong>{new Date(active.date).toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' })}</strong>
            {SERIES.map((s) => (
              <span key={s.key} className="tooltip__row"><i className={`legend__swatch legend__swatch--${s.key}`} />{s.label}<b>{active[s.key]}</b></span>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>Daily drift detections</caption>
        <thead><tr><th>Date</th><th>Critical</th><th>Warning</th><th>Info</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.critical}</td><td>{d.warning}</td><td>{d.info}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
