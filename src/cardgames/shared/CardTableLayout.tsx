import React, { useState } from 'react';
import { GAME_CATALOG, type CardGameId } from '../../types/game';
import { CARD_LEVELS } from '../../engines/ladders';
import { RankPicker } from '../../components/game/RankPicker';
import { Dialog } from '../../components/game/MatchUI';

export interface TableAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Emphasised primary action (e.g. 히트, 고, 콜). */
  primary?: boolean;
}

export interface CardTableLayoutProps {
  gameId: CardGameId;
  status: { label: string; tone: 'mine' | 'ai' | 'over' | 'idle' };
  /** AI level control — shown only when the game has a ladder in CARD_LEVELS. */
  level?: { value: number; onChange: (v: number) => void };
  /** Everything drawn on the felt. */
  table: React.ReactNode;
  /** Side-panel body: scores, captured cards, log… */
  panel?: React.ReactNode;
  /** Bottom toolbar of the side panel. */
  actions?: TableAction[];
  rules: React.ReactNode;
  onExit: () => void;
  felt?: 'green' | 'navy' | 'wine';
}

const FELT: Record<NonNullable<CardTableLayoutProps['felt']>, string> = {
  green: 'felt-green',
  navy: 'felt-navy',
  wine: 'felt-wine',
};

/** Shared chrome for card games, matching the board-game screen. */
export const CardTableLayout: React.FC<CardTableLayoutProps> = ({
  gameId,
  status,
  level,
  table,
  panel,
  actions = [],
  rules,
  onExit,
  felt = 'green',
}) => {
  const [rulesOpen, setRulesOpen] = useState(false);
  const meta = GAME_CATALOG[gameId];
  const spec = CARD_LEVELS[gameId];

  const tone =
    status.tone === 'over'
      ? 'bg-white/[0.05] text-slate-400'
      : status.tone === 'ai'
        ? 'bg-cyan-400/10 text-cyan-200'
        : status.tone === 'mine'
          ? 'bg-emerald-400/10 text-emerald-200'
          : 'bg-white/[0.05] text-slate-300';
  const dot =
    status.tone === 'over'
      ? 'bg-slate-500'
      : status.tone === 'ai'
        ? 'bg-cyan-400 animate-pulse'
        : status.tone === 'mine'
          ? 'bg-emerald-400'
          : 'bg-slate-400';

  return (
    <main className="relative overflow-x-clip max-w-[1240px] mx-auto px-4 sm:px-8 pt-5 sm:pt-7 pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 lg:gap-10 items-start">
        {/* Table */}
        <section className="relative w-full">
          <div className="wood-frame rounded-[28px] p-2.5 sm:p-3">
            <div
              className={`${FELT[felt]} relative rounded-[22px] overflow-hidden min-h-[560px] lg:h-[calc(100svh-150px)] lg:max-h-[880px] lg:min-h-[600px] flex flex-col`}
            >
              {table}
            </div>
          </div>
        </section>

        {/* Panel */}
        <aside className="glass-panel rounded-[24px] flex flex-col overflow-hidden lg:sticky lg:top-[88px] lg:h-[calc(100svh-120px)] lg:max-h-[880px] lg:min-h-[560px]">
          <div className="px-6 pt-6 pb-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <button type="button" onClick={onExit} className="hover:text-slate-200 transition-colors cursor-pointer">
                  로비
                </button>
                <span className="text-slate-600" aria-hidden>
                  /
                </span>
                <span className="tracking-[0.16em]">{meta.englishName}</span>
              </div>
              <h1 className="font-display text-[28px] leading-tight font-bold text-slate-50 mt-1.5">{meta.name}</h1>
            </div>
            <span className={`mt-1 shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${tone}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
              {status.label}
            </span>
          </div>

          {spec && level && (
            <div className="px-6 pb-5">
              <RankPicker spec={spec} value={level.value} onChange={level.onChange} />
            </div>
          )}

          <div className="flex-1 min-h-[200px] flex flex-col border-t border-white/[0.06] px-6 pt-4 pb-4 overflow-y-auto">
            {panel}
          </div>

          <div className="border-t border-white/[0.06] bg-black/15 px-4 py-3">
            <div className="flex items-stretch gap-1">
              {actions.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={a.onClick}
                  disabled={a.disabled}
                  className={`flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
                    a.danger
                      ? 'text-rose-300/90 hover:bg-rose-500/10'
                      : a.primary
                        ? 'text-cyan-200 hover:bg-cyan-400/10'
                        : 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]'
                  }`}
                >
                  {a.icon}
                  {a.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium text-slate-300 hover:text-slate-50 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="w-[18px] h-[18px] rounded-full border-[1.6px] border-current flex items-center justify-center text-[11px] font-bold leading-none">
                  ?
                </span>
                규칙
              </button>
            </div>
          </div>
        </aside>
      </div>

      <Dialog open={rulesOpen} onClose={() => setRulesOpen(false)} label={`${meta.name} 규칙`} width="max-w-lg">
        <div className="p-6 space-y-3 max-h-[70vh] overflow-y-auto">
          <div className="text-[11px] tracking-[0.16em] text-slate-500">{meta.englishName}</div>
          <h2 className="font-display text-xl font-bold text-slate-50">{meta.name} 규칙</h2>
          <div className="text-sm text-slate-300 leading-relaxed space-y-2">{rules}</div>
          <p className="pt-3 border-t border-white/[0.06] text-[11px] text-slate-500 leading-relaxed">
            {gameId === 'gostop' ? (
              <>
                화투 그림: Marcus Richert · Louie Mantia (Wikimedia Commons,{' '}
                <a
                  href="https://creativecommons.org/licenses/by-sa/4.0/"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2 hover:text-slate-300"
                >
                  CC BY-SA 4.0
                </a>
                ), 크기 조정·변환됨
              </>
            ) : (
              <>카드 그림: English pattern playing cards, Dmitry Fomin 외 (Wikimedia Commons, CC0)</>
            )}
          </p>
        </div>
        <div className="px-6 pb-6 flex justify-end">
          <button
            type="button"
            data-autofocus
            onClick={() => setRulesOpen(false)}
            className="px-5 py-2 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer"
          >
            확인
          </button>
        </div>
      </Dialog>
    </main>
  );
};

/* ------------------------------------------------------------------ */
/* Chips (블랙잭 · 홀덤)                                                */
/* ------------------------------------------------------------------ */

const CHIP_DENOMS: { value: number; face: string; edge: string }[] = [
  { value: 1000, face: '#2b2522', edge: '#d9b54a' },
  { value: 500, face: '#5b3a7a', edge: '#efe6d2' },
  { value: 100, face: '#1f1d1a', edge: '#efe6d2' },
  { value: 25, face: '#2f6b4c', edge: '#efe6d2' },
  { value: 5, face: '#a8322d', edge: '#efe6d2' },
  { value: 1, face: '#ece6d8', edge: '#4a6fa5' },
];

/** A small stack of casino chips that visually represents an amount. */
export const ChipStack: React.FC<{ amount: number; label?: string; className?: string }> = ({
  amount,
  label,
  className = '',
}) => {
  const chips: (typeof CHIP_DENOMS)[number][] = [];
  let rest = Math.max(0, Math.floor(amount));
  for (const d of CHIP_DENOMS) {
    while (rest >= d.value && chips.length < 10) {
      chips.push(d);
      rest -= d.value;
    }
  }
  return (
    <div className={`inline-flex flex-col items-center gap-1 ${className}`}>
      <div className="relative w-9" style={{ height: 22 + Math.max(0, chips.length - 1) * 4 }}>
        {chips
          .slice()
          .reverse()
          .map((d, i) => (
            <svg key={i} viewBox="0 0 40 24" className="absolute left-0 w-9" style={{ bottom: i * 4 }} aria-hidden>
              <ellipse cx="20" cy="14" rx="18" ry="8" fill="#000" opacity="0.35" />
              <ellipse cx="20" cy="12" rx="18" ry="8" fill={d.face} />
              <ellipse cx="20" cy="12" rx="18" ry="8" fill="none" stroke={d.edge} strokeWidth="2.4" strokeDasharray="5 4" />
              <ellipse cx="20" cy="11" rx="10" ry="4.4" fill="none" stroke={d.edge} strokeOpacity="0.7" strokeWidth="1" />
            </svg>
          ))}
      </div>
      {label !== undefined && (
        <span className="px-2 py-0.5 rounded-full bg-black/40 text-[11px] font-semibold text-slate-100 tabular-nums">{label}</span>
      )}
    </div>
  );
};
