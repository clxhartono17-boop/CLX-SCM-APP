import React from 'react';
import { formatNumber, formatRupiah } from '../utils/format';

export interface ChartDatum {
  label: string;
  value: number;
  color: string;
}

export function HorizontalBreakdownChart({
  title,
  subtitle,
  data,
  isCurrency = false,
}: {
  title: string;
  subtitle?: string;
  data: ChartDatum[];
  isCurrency?: boolean;
}) {
  const maxValue = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((sum, d) => sum + d.value, 0);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs font-medium text-slate-600 tabular-nums">
          Total: {isCurrency ? formatRupiah(total) : formatNumber(total)}
        </span>
      </div>

      <div className="space-y-3">
        {data.map((item) => {
          const pct = Math.round((item.value / maxValue) * 100);
          return (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">{item.label}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {isCurrency ? formatRupiah(item.value) : formatNumber(item.value)}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded bg-slate-100">
                <div
                  className="h-full rounded transition-all duration-300"
                  style={{ width: `${Math.max(item.value > 0 ? 4 : 0, pct)}%`, backgroundColor: item.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function DonutBreakdownChart({
  title,
  subtitle,
  data,
}: {
  title: string;
  subtitle?: string;
  data: ChartDatum[];
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;
  const segments = data.map((d) => {
    const ratio = total > 0 ? d.value / total : 0;
    const strokeDasharray = `${ratio * circumference} ${circumference}`;
    const strokeDashoffset = -cumulative * circumference;
    cumulative += ratio;
    return { ...d, strokeDasharray, strokeDashoffset, pct: Math.round(ratio * 100) };
  });

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
      </div>

      <div className="flex flex-col items-center gap-6 sm:flex-row">
        <div className="relative h-36 w-36 shrink-0">
          <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label={title}>
            <circle cx="70" cy="70" r={radius} fill="none" stroke="#F1F5F9" strokeWidth="18" />
            {total > 0 &&
              segments.map((seg) => (
                <circle
                  key={seg.label}
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="18"
                  strokeDasharray={seg.strokeDasharray}
                  strokeDashoffset={seg.strokeDashoffset}
                />
              ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
              {formatNumber(total)}
            </span>
            <span className="text-[11px] text-slate-500">Total</span>
          </div>
        </div>

        <div className="w-full flex-1 space-y-2.5">
          {segments.map((seg) => (
            <div key={seg.label} className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="font-medium text-slate-700">{seg.label}</span>
              </div>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatNumber(seg.value)} ({seg.pct}%)
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
