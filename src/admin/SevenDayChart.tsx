import React, { useMemo, useState } from 'react';
import type { DailyMetricPoint } from './adminApi';

type MetricKey = 'plays' | 'searches' | 'quotaUnits';

const METRICS: Array<{ key: MetricKey; label: string; color: string; stroke: string }> = [
  { key: 'plays', label: 'Plays', color: 'rgba(255,255,255,0.28)', stroke: '#F5F5F7' },
  { key: 'searches', label: 'Searches', color: 'rgba(255,179,71,0.3)', stroke: '#FFB347' },
  { key: 'quotaUnits', label: 'Quota', color: 'rgba(96,165,250,0.32)', stroke: '#60A5FA' },
];

function shortDayLabel(dateStr: string): string {
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return dateStr.slice(-5);
  return new Date(parsed).toLocaleDateString('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  });
}

const SevenDayChart: React.FC<{ days: DailyMetricPoint[] }> = ({ days }) => {
  const [metric, setMetric] = useState<MetricKey>('plays');
  const activeMeta = METRICS.find((m) => m.key === metric) ?? METRICS[0];

  const { values, maxVal, total } = useMemo(() => {
    const list = days.map((d) => Number(d[metric] || 0));
    const peak = Math.max(1, ...list);
    const sum = list.reduce((acc, v) => acc + v, 0);
    return { values: list, maxVal: peak, total: sum };
  }, [days, metric]);

  const width = 560;
  const height = 160;
  const padX = 24;
  const padY = 18;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const coords = values.map((val, idx) => {
    const x =
      values.length <= 1 ? padX + plotW / 2 : padX + (idx / (values.length - 1)) * plotW;
    const y = padY + plotH - (val / maxVal) * plotH;
    return { x, y, val, label: shortDayLabel(days[idx]?.date || days[idx]?.dateKey || '') };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padY + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + plotH).toFixed(1)} Z`
      : '';

  return (
    <section
      data-testid="admin-seven-day-chart"
      className="admin-glass rounded-[24px] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">7-Day Activity</h2>
          <p className="text-xs text-white/60 admin-tabular">
            {total.toLocaleString()} total {activeMeta.label.toLowerCase()} in last 7 days
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 rounded-full admin-glass-pill">
          {METRICS.map((m) => {
            const selected = m.key === metric;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => setMetric(m.key)}
                className={`min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors ${
                  selected ? 'bg-white text-black' : 'text-white/75 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-40 block"
          role="img"
          aria-label={`7-day ${activeMeta.label} trend`}
        >
          <defs>
            <linearGradient id="adminChartFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={activeMeta.stroke} stopOpacity="0.34" />
              <stop offset="100%" stopColor={activeMeta.stroke} stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {[0, 0.5, 1].map((frac) => {
            const y = padY + plotH * frac;
            return (
              <line
                key={frac}
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="rgba(255,255,255,0.09)"
                strokeDasharray="3 4"
              />
            );
          })}

          {areaPath && <path d={areaPath} fill="url(#adminChartFill)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={activeMeta.stroke}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {coords.map((pt, i) => (
            <g key={`${pt.label}-${i}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r="4"
                fill="#0D0D10"
                stroke={activeMeta.stroke}
                strokeWidth="2"
              />
            </g>
          ))}
        </svg>

        <div className="grid grid-cols-7 gap-1 pt-1 text-center">
          {coords.map((pt, i) => (
            <div key={`lbl-${i}`} className="min-w-0">
              <p className="text-[11px] font-semibold text-white admin-tabular truncate">
                {pt.val.toLocaleString()}
              </p>
              <p className="text-[10px] text-white/55 truncate">{pt.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default SevenDayChart;
