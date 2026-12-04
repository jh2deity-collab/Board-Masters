import React from 'react';
import { PlayingCard } from '../shared/PlayingCard';
import { ChipStack } from '../shared/CardTableLayout';
import { toPlayingCard, type Card } from './cards';
import type { ActionRecord, HandRecap, HistoryEntry } from './engine';

/** Keyframes used only by this game (scoped names, injected once with the table). */
export const HoldemStyles: React.FC = () => (
  <style>{`
@keyframes hd-deal { from { opacity: 0; transform: translateY(-26px) scale(0.86) rotate(-4deg); } to { opacity: 1; transform: none; } }
@keyframes hd-flip { 0% { transform: rotateY(90deg); } 100% { transform: rotateY(0); } }
@keyframes hd-chip { from { opacity: 0; transform: translateY(var(--hd-from, 14px)) scale(0.85); } to { opacity: 1; transform: none; } }
@keyframes hd-pop { 0% { opacity: 0; transform: translateY(6px) scale(0.92); } 100% { opacity: 1; transform: none; } }
@keyframes hd-glow { 0%,100% { box-shadow: 0 0 0 2px rgba(222,196,134,0.9), 0 0 18px 2px rgba(222,196,134,0.35); } 50% { box-shadow: 0 0 0 2px rgba(222,196,134,1), 0 0 26px 6px rgba(222,196,134,0.5); } }
@keyframes hd-dots { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
.hd-deal { animation: hd-deal 0.42s cubic-bezier(0.16, 1, 0.3, 1) both; }
.hd-flip { animation: hd-flip 0.38s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
.hd-chip { animation: hd-chip 0.35s cubic-bezier(0.16, 1, 0.3, 1) both; }
.hd-pop { animation: hd-pop 0.3s cubic-bezier(0.16, 1, 0.3, 1) both; }
.hd-win { animation: hd-glow 1.6s ease-in-out infinite; border-radius: 7%; }
.hd-dot { animation: hd-dots 1.2s infinite; }
.hd-range { -webkit-appearance: none; appearance: none; height: 6px; border-radius: 9999px; background: linear-gradient(to right, #d0ad62 var(--hd-fill, 0%), rgba(255,255,255,0.12) var(--hd-fill, 0%)); outline: none; }
.hd-range::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 22px; height: 22px; border-radius: 9999px; background: #f4ead0; border: 3px solid #9b7834; box-shadow: 0 2px 6px rgba(0,0,0,0.5); cursor: pointer; }
.hd-range::-moz-range-thumb { width: 18px; height: 18px; border-radius: 9999px; background: #f4ead0; border: 3px solid #9b7834; cursor: pointer; }
`}</style>
);

export const fmt = (n: number) => n.toLocaleString('ko-KR');

/** A card with optional deal / flip animation and showdown highlight. */
export const TableCard: React.FC<{
  card?: Card | null;
  faceDown?: boolean;
  size: string;
  highlight?: boolean;
  dim?: boolean;
  anim?: 'deal' | 'flip' | null;
  delay?: number;
  recent?: boolean;
}> = ({ card, faceDown, size, highlight, dim, anim, delay = 0, recent }) => (
  <div
    className={`relative shrink-0 transition-transform duration-300 ${highlight ? '-translate-y-1.5' : ''} ${anim === 'deal' ? 'hd-deal' : anim === 'flip' ? 'hd-flip' : ''}`}
    style={{ animationDelay: `${delay}ms` }}
  >
    <div className={highlight ? 'hd-win' : ''}>
      <PlayingCard card={card == null || faceDown ? null : toPlayingCard(card)} faceDown={faceDown} className={size} dimmed={dim} recent={recent} />
    </div>
  </div>
);

/** Empty board slot. */
export const CardSlot: React.FC<{ size: string }> = ({ size }) => (
  <div className={`${size} aspect-[2/3] shrink-0 rounded-[8%] border border-dashed border-white/15 bg-black/10`} />
);

export function actionLabel(a: ActionRecord): string {
  if (a.kind === 'sb') return `SB ${fmt(a.amount)}`;
  if (a.kind === 'bb') return `BB ${fmt(a.amount)}`;
  if (a.kind === 'fold') return '폴드';
  if (a.kind === 'check') return '체크';
  if (a.allIn) return `올인 ${fmt(a.to)}`;
  if (a.kind === 'call') return `콜 ${fmt(a.amount)}`;
  if (a.kind === 'bet') return `벳 ${fmt(a.to)}`;
  return `레이즈 ${fmt(a.to)}`;
}

const badgeTone = (a: ActionRecord) =>
  a.kind === 'fold'
    ? 'bg-black/45 text-slate-400 border-white/10'
    : a.allIn
      ? 'bg-rose-500/25 text-rose-100 border-rose-300/40'
      : a.kind === 'bet' || a.kind === 'raise'
        ? 'bg-cyan-400/20 text-cyan-100 border-cyan-300/40'
        : 'bg-black/45 text-slate-200 border-white/10';

export const ActionBadge: React.FC<{ action: ActionRecord | null }> = ({ action }) =>
  action ? (
    <span
      key={`${action.street}-${action.kind}-${action.to}`}
      className={`hd-pop inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap ${badgeTone(action)}`}
    >
      {actionLabel(action)}
    </span>
  ) : null;

export const DealerButton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span
    title="딜러 버튼 (스몰 블라인드)"
    className={`inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#f6f2ea] text-[#1f1b17] text-[11px] font-extrabold shadow-[0_2px_6px_rgba(0,0,0,0.55),inset_0_-2px_0_rgba(0,0,0,0.15)] border border-[#c8c0b2] ${className}`}
  >
    D
  </span>
);

/** Seat plate: avatar, name, stack, action badge. */
export const SeatPlate: React.FC<{
  who: 'me' | 'ai';
  name: string;
  sub: string;
  stack: number;
  active: boolean;
  thinking?: boolean;
  button: boolean;
  action: ActionRecord | null;
  /** Showdown hand shown instead of the action badge. */
  reveal?: string | null;
  allIn: boolean;
  winner?: boolean;
}> = ({ who, name, sub, stack, active, thinking, button, action, reveal, allIn, winner }) => (
  <div
    className={`relative flex items-center gap-2.5 sm:gap-3 pl-1.5 pr-3 sm:pr-4 py-1.5 rounded-full border backdrop-blur-sm transition-all duration-300 ${
      winner
        ? 'bg-cyan-400/15 border-cyan-300/60 shadow-[0_0_24px_-4px_rgba(222,196,134,0.6)]'
        : active
          ? 'bg-black/45 border-emerald-300/50 shadow-[0_0_0_3px_rgba(132,174,145,0.18)]'
          : 'bg-black/35 border-white/10'
    }`}
  >
    <span
      className={`relative w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-full flex items-center justify-center text-[13px] font-bold ${
        who === 'ai' ? 'bg-gradient-to-br from-slate-700 to-slate-900 text-cyan-200 border border-cyan-400/30' : 'bg-gradient-to-br from-cyan-300 to-cyan-600 text-slate-950'
      }`}
    >
      {who === 'ai' ? 'AI' : '나'}
      {active && <span className="absolute -inset-1 rounded-full border-2 border-emerald-300/60 animate-pulse-ring" aria-hidden />}
    </span>
    <span className="min-w-0 leading-tight">
      <span className="flex items-center gap-1.5">
        <span className="text-[13px] font-semibold text-slate-100 whitespace-nowrap">{name}</span>
        {!reveal && sub && <span className="text-[11px] text-slate-400 whitespace-nowrap hidden min-[380px]:inline">{sub}</span>}
      </span>
      <span className="flex items-center gap-1 text-[15px] sm:text-base font-bold text-cyan-100 tabular-nums">
        {fmt(stack)}
        {allIn && <span className="ml-1 text-[10px] font-bold tracking-wider text-rose-200">ALL-IN</span>}
      </span>
    </span>
    {reveal ? (
      <span className={`hd-pop ml-0.5 inline-flex px-2.5 py-0.5 rounded-full border text-[11px] sm:text-xs font-semibold whitespace-nowrap ${winner ? 'bg-cyan-300/25 border-cyan-200/60 text-cyan-50' : 'bg-black/45 border-white/10 text-slate-200'}`}>{reveal}</span>
    ) : thinking ? (
      <span className="flex items-center gap-1 ml-1" aria-label="생각 중">
        {[0, 1, 2].map((i) => (
          <span key={i} className="hd-dot w-1.5 h-1.5 rounded-full bg-cyan-200" style={{ animationDelay: `${i * 160}ms` }} />
        ))}
      </span>
    ) : (
      <span className="ml-0.5">
        <ActionBadge action={action} />
      </span>
    )}
    {button && <DealerButton className="absolute -right-2 -top-2" />}
  </div>
);

/** Chips a seat has put in on this street. */
export const BetChips: React.FC<{ amount: number; from: 'top' | 'bottom' }> = ({ amount, from }) => (
  <div className="h-[36px] sm:h-[46px] flex items-center justify-center">
    {amount > 0 && (
      <div key={amount} className="hd-chip" style={{ ['--hd-from' as string]: from === 'top' ? '-18px' : '18px' }}>
        <ChipStack amount={amount} label={fmt(amount)} className="flex-row! gap-1.5!" />
      </div>
    )}
  </div>
);

/** Casino chip emblem for the result dialog. */
export const ChipEmblem: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 64 64" className={className} aria-hidden>
    <circle cx="32" cy="32" r="29" fill="#2b2522" stroke="#d0ad62" strokeWidth="2" />
    <circle cx="32" cy="32" r="29" fill="none" stroke="#efe6d2" strokeWidth="6" strokeDasharray="9 9.2" />
    <circle cx="32" cy="32" r="19" fill="none" stroke="#d0ad62" strokeWidth="1.5" />
    <path d="M32 19c-3 5-11 10-11 15.5 0 4.2 4.3 6.3 8 3.6-.4 2.6-1.7 4.4-3.6 5.4h13.2c-1.9-1-3.2-2.8-3.6-5.4 3.7 2.7 8 .6 8-3.6C43 29 35 24 32 19Z" fill="#dec486" />
  </svg>
);

const STREET_KO: Record<HandRecap['street'], string> = { preflop: '프리플롭', flop: '플롭', turn: '턴', river: '리버', showdown: '쇼다운' };

/** Compact recap of the last finished hand: both hands (the AI's only if shown), the board and the outcome. */
export const HandRecapCard: React.FC<{ entry: HistoryEntry & { recap: HandRecap } }> = ({ entry }) => {
  const r = entry.recap;
  const mini = 'w-[30px]';
  const outcome =
    r.folder !== null
      ? `${r.folder === 0 ? '내가' : 'AI가'} ${STREET_KO[r.street]}에서 폴드`
      : entry.winner === 'split'
        ? `스플릿 · ${r.myHand ?? ''}`
        : entry.winner === 0
          ? `${r.myHand} 승리`
          : `AI ${r.aiHand} 승리`;
  return (
    <div className="rounded-2xl bg-black/20 border border-white/[0.06] px-3.5 py-3">
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] text-slate-500">지난 핸드 · #{entry.no}</span>
        <span className={`text-xs font-semibold tabular-nums ${entry.net > 0 ? 'text-cyan-200' : entry.net < 0 ? 'text-rose-200' : 'text-slate-400'}`}>
          {entry.net > 0 ? '+' : ''}
          {fmt(entry.net)}
        </span>
      </div>
      <div className="mt-2 flex items-end gap-3">
        <div>
          <div className="text-[10px] text-slate-500 mb-1">나</div>
          <div className="flex gap-0.5">
            {r.mine.map((c) => (
              <PlayingCard key={c} card={toPlayingCard(c)} className={mini} />
            ))}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[10px] text-slate-500 mb-1">보드</div>
          <div className="flex gap-0.5">
            {[0, 1, 2, 3, 4].map((i) =>
              i < r.board.length ? (
                <PlayingCard key={i} card={toPlayingCard(r.board[i])} className={mini} />
              ) : (
                <div key={i} className={`${mini} aspect-[2/3] rounded-[8%] border border-dashed border-white/10`} />
              ),
            )}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 mb-1 text-right">AI</div>
          <div className="flex gap-0.5">
            {r.ai
              ? r.ai.map((c) => <PlayingCard key={c} card={toPlayingCard(c)} className={mini} />)
              : [0, 1].map((i) => <PlayingCard key={i} faceDown className={mini} />)}
          </div>
        </div>
      </div>
      <div className="mt-2 text-xs text-slate-300 truncate">
        {outcome}
        {r.folder === null && entry.winner !== 'split' && r.myHand && r.aiHand && (
          <span className="text-slate-400"> · {entry.winner === 0 ? `AI ${r.aiHand}` : `나 ${r.myHand}`}</span>
        )}
        <span className="text-slate-500"> · 팟 {fmt(entry.pot)}</span>
      </div>
    </div>
  );
};

/** Small on/off switch. */
export const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    onClick={() => onChange(!on)}
    className="inline-flex items-center gap-2 text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
  >
    {label}
    <span className={`relative w-8 h-[18px] rounded-full transition-colors ${on ? 'bg-cyan-400/80' : 'bg-white/15'}`}>
      <span className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-slate-50 shadow transition-transform ${on ? 'translate-x-[14px]' : ''}`} />
    </span>
  </button>
);
