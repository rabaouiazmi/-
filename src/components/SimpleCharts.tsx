import React from 'react';

export const BarComparisonChart: React.FC<{
  title: string;
  data: Array<{ label: string; primary: number; secondary?: number }>;
  primaryLabel: string;
  secondaryLabel?: string;
}> = ({ title, data, primaryLabel, secondaryLabel }) => {
  const maxVal = Math.max(
    1,
    ...data.flatMap((d) => [d.primary, d.secondary ?? 0])
  );

  return (
    <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-bold text-stone-900 dark:text-zinc-100">{title}</h3>
        <div className="flex items-center gap-4 text-xs text-stone-600 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 inline-block" />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-orange-600 inline-block" />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-sm text-stone-400">
          لا توجد بيانات كافية للرسم البياني
        </div>
      ) : (
        <div className="space-y-3">
          {data.map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-stone-700 dark:text-zinc-300 truncate max-w-[60%]">
                  {row.label}
                </span>
                <span className="tabular-nums font-mono text-stone-600 dark:text-zinc-400">
                  {row.primary.toLocaleString('ar-TN')}
                  {row.secondary !== undefined ? ` / ${row.secondary.toLocaleString('ar-TN')}` : ''}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden flex gap-0.5">
                <div
                  className="h-full bg-emerald-700 rounded-full transition-all"
                  style={{ width: `${Math.min(100, (row.primary / maxVal) * 100)}%` }}
                />
              </div>
              {row.secondary !== undefined && (
                <div className="h-2 w-full rounded-full bg-stone-100 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-orange-600 rounded-full transition-all"
                    style={{ width: `${Math.min(100, (row.secondary / maxVal) * 100)}%` }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const DonutMetricChart: React.FC<{
  title: string;
  segments: Array<{ label: string; value: number; color: string }>;
}> = ({ title, segments }) => {
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="rounded-2xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
      <h3 className="text-sm font-bold text-stone-900 dark:text-zinc-100 mb-4">{title}</h3>
      <div className="flex items-center gap-6">
        <svg viewBox="0 0 100 100" className="w-28 h-28 shrink-0 -rotate-90">
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="transparent"
            stroke="currentColor"
            strokeWidth="12"
            className="text-stone-100 dark:text-zinc-800"
          />
          {total > 0 &&
            segments.map((seg) => {
              const dash = (seg.value / total) * circumference;
              const currentOffset = offset;
              offset += dash;
              return (
                <circle
                  key={seg.label}
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="transparent"
                  stroke={seg.color}
                  strokeWidth="12"
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={-currentOffset}
                />
              );
            })}
        </svg>
        <div className="space-y-2 flex-1 min-w-0">
          {segments.map((seg) => {
            const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
            return (
              <div key={seg.label} className="flex items-center justify-between text-xs gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: seg.color }}
                  />
                  <span className="text-stone-700 dark:text-zinc-300 truncate">{seg.label}</span>
                </div>
                <span className="tabular-nums font-mono text-stone-900 dark:text-zinc-100 font-semibold shrink-0">
                  {seg.value} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
