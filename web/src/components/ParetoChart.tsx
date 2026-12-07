import type { Insights } from '../lib/api';
import { vitalFew } from '../lib/format';

const W = 720;
const H = 300;
const M = { top: 24, right: 44, bottom: 34, left: 48 };

/** Round a maximum up to a tidy axis ceiling: 87 → 100, 430 → 500, 1240 → 1500. */
export function niceCeiling(value: number): number {
  if (value <= 0) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10];
  return steps.map((s) => s * magnitude).find((candidate) => candidate >= value) ?? 10 * magnitude;
}

/**
 * Pareto chart: bars are lost minutes per machine (worst first), the line is
 * the cumulative share, and the dashed line marks 80%. The machines needed to
 * reach 80% — the "vital few" — are filled amber.
 */
export function ParetoChart({
  rows,
  title,
  description,
  barLabel,
}: {
  rows: Insights['byMachine'];
  title: string;
  description: string;
  /** The hover text of one bar, in the reader's language. */
  barLabel: (row: Insights['byMachine'][number]) => string;
}) {
  const plotW = W - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const ceiling = niceCeiling(Math.max(...rows.map((r) => r.minutes)));
  const band = plotW / rows.length;
  const barW = Math.min(64, band * 0.62);
  const vital = vitalFew(rows);
  const x = (i: number) => M.left + band * i + band / 2;
  const yMinutes = (minutes: number) => M.top + plotH * (1 - minutes / ceiling);
  const yPct = (pct: number) => M.top + plotH * (1 - pct / 100);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg className="pareto" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${description}`}>
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            className="pareto__grid"
            x1={M.left}
            x2={W - M.right}
            y1={M.top + plotH * (1 - tick)}
            y2={M.top + plotH * (1 - tick)}
          />
          <text x={M.left - 8} y={M.top + plotH * (1 - tick) + 4} textAnchor="end">
            {Math.round(ceiling * tick)}
          </text>
          <text x={W - M.right + 8} y={M.top + plotH * (1 - tick) + 4}>
            {tick * 100}%
          </text>
        </g>
      ))}

      {rows.map((row, i) => (
        <g key={row.machineId}>
          <rect
            className={`pareto__bar${i < vital ? ' pareto__bar--vital' : ''}`}
            style={{ '--i': i } as React.CSSProperties}
            x={x(i) - barW / 2}
            y={yMinutes(row.minutes)}
            width={barW}
            height={Math.max(1, M.top + plotH - yMinutes(row.minutes))}
          >
            <title>{barLabel(row)}</title>
          </rect>
          <text className="pareto__value" x={x(i)} y={yMinutes(row.minutes) - 6} textAnchor="middle">
            {row.minutes}
          </text>
          <text x={x(i)} y={H - 12} textAnchor="middle">
            {row.code}
          </text>
        </g>
      ))}

      <line className="pareto__axis" x1={M.left} x2={W - M.right} y1={M.top + plotH} y2={M.top + plotH} />
      <line className="pareto__threshold" x1={M.left} x2={W - M.right} y1={yPct(80)} y2={yPct(80)} />
      <polyline
        className="pareto__line"
        points={rows.map((row, i) => `${x(i)},${yPct(row.cumulativePct)}`).join(' ')}
      />
      {rows.map((row, i) => (
        <circle key={row.machineId} className="pareto__dot" cx={x(i)} cy={yPct(row.cumulativePct)} r="4" />
      ))}
    </svg>
  );
}
