import React from 'react';
import type { LevelSpec } from '../../engines/ladders';

interface Props {
  spec: LevelSpec;
  value: number;
  onChange: (value: number) => void;
  /** Smaller type and no description, for lobby cards. */
  compact?: boolean;
}

/** AI level picker for any ladder: 18급–9단 or a 400–2400 rating scale. */
export const RankPicker: React.FC<Props> = ({ spec, value, onChange, compact }) => {
  const label = spec.label(value);
  const tier = spec.tier(value);
  const pct = (value / spec.max) * 100;
  const splitPct = (spec.split / spec.max) * 100;
  const step = (d: number) => onChange(Math.min(spec.max, Math.max(0, value + d)));

  const stepBtn =
    'w-8 h-8 shrink-0 rounded-full border border-white/[0.1] text-slate-300 hover:text-slate-50 hover:border-white/25 hover:bg-white/[0.05] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer flex items-center justify-center text-base leading-none';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <span
            className={`font-display font-bold text-slate-50 tabular-nums leading-none ${
              compact ? 'text-[22px]' : 'text-[28px]'
            }`}
          >
            {label}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-400/12 border border-emerald-400/25 text-emerald-200 text-[11px] font-semibold">
            {tier}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" className={stepBtn} onClick={() => step(-1)} disabled={value <= 0} aria-label="한 단계 낮추기">
            −
          </button>
          <button type="button" className={stepBtn} onClick={() => step(1)} disabled={value >= spec.max} aria-label="한 단계 높이기">
            +
          </button>
        </div>
      </div>

      <div className="relative pt-1">
        {/* lower / upper bands under the track */}
        <div className="absolute left-0 right-0 top-[15px] h-[4px] rounded-full overflow-hidden pointer-events-none flex">
          <span className="h-full bg-white/[0.08]" style={{ width: `calc(${splitPct}% - 2px)` }} />
          <span className="h-full w-[4px]" />
          <span className="h-full flex-1 bg-emerald-400/20" />
        </div>
        <div
          className="absolute left-0 top-[15px] h-[4px] rounded-full pointer-events-none bg-gradient-to-r from-cyan-600 via-cyan-400 to-emerald-300"
          style={{ width: `${pct}%` }}
        />
        <input
          type="range"
          min={0}
          max={spec.max}
          step={1}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={`AI ${spec.unit}`}
          aria-valuetext={`${label} · ${tier}`}
          className="rank-range relative w-full"
        />
        <div className="flex gap-3 text-[11px] text-slate-500 mt-1.5 tabular-nums">
          <span className="whitespace-nowrap">{spec.bands[0]}</span>
          <span className="flex-1 text-right whitespace-nowrap text-emerald-300/90">{spec.bands[1]}</span>
        </div>
      </div>

      {!compact && <p className="text-xs text-slate-400 leading-relaxed">{spec.tierDesc(value)}</p>}
      {!compact && spec.note && <p className="text-[11px] text-slate-500 leading-relaxed">{spec.note}</p>}
    </div>
  );
};
