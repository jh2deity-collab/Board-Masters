import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardGameProps } from '../shared/types';
import { CardTableLayout, ChipStack, type TableAction } from '../shared/CardTableLayout';
import { PlayingCard } from '../shared/PlayingCard';
import { ConfirmDialog } from '../../components/game/MatchUI';
import { sound } from '../../utils/sound';
import {
  CHIP_VALUES,
  MAX_BET,
  MIN_BET,
  RESULT_LABEL,
  START_BANKROLL,
  act,
  addChip,
  adviseCurrent,
  clearBet,
  countInfo,
  createGame,
  deal,
  formatChips,
  handIsBlackjack,
  handTotal,
  insuranceCost,
  isBetting,
  isBroke,
  legalActions,
  maxBet,
  parseSaved,
  rebet,
  rebuy,
  resolveInsurance,
  signed,
  totalLabel,
  type CountInfo,
  type Dealt,
  type GameState,
  type Hand,
  type HandResult,
  type PlayerAction,
  type Round,
} from './engine';

/* ------------------------------------------------------------------ */
/* Small visual pieces                                                 */
/* ------------------------------------------------------------------ */

const CHIP_STYLE: Record<number, { face: string; edge: string; text: string }> = {
  5: { face: '#a8322d', edge: '#efe6d2', text: '#fff6ea' },
  25: { face: '#2f6b4c', edge: '#efe6d2', text: '#fff6ea' },
  100: { face: '#1f1d1a', edge: '#efe6d2', text: '#f4ead0' },
  500: { face: '#5b3a7a', edge: '#efe6d2', text: '#fff6ea' },
};

const ChipButton: React.FC<{ value: number; disabled?: boolean; onClick: () => void; hotkey: string }> = ({
  value,
  disabled,
  onClick,
  hotkey,
}) => {
  const st = CHIP_STYLE[value];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={`${value}칩 추가 (${hotkey})`}
      title={`${value}칩 · 단축키 ${hotkey}`}
      className="group relative w-12 h-12 sm:w-14 sm:h-14 rounded-full cursor-pointer transition-transform duration-150 hover:-translate-y-1 active:translate-y-0 disabled:opacity-35 disabled:pointer-events-none drop-shadow-[0_6px_8px_rgba(0,0,0,0.45)]"
    >
      <svg viewBox="0 0 60 60" className="w-full h-full" aria-hidden>
        <circle cx="30" cy="30" r="29" fill={st.face} />
        <circle cx="30" cy="30" r="25.5" fill="none" stroke={st.edge} strokeWidth="5" strokeDasharray="7.4 6" />
        <circle cx="30" cy="30" r="18.5" fill={st.face} stroke={st.edge} strokeOpacity="0.55" strokeWidth="1.2" />
        <circle cx="30" cy="30" r="29" fill="none" stroke="#000" strokeOpacity="0.25" strokeWidth="1" />
        <ellipse cx="24" cy="18" rx="14" ry="7" fill="#fff" opacity="0.08" />
        <text
          x="30"
          y="34.5"
          textAnchor="middle"
          fontSize={value >= 100 ? 13 : 15}
          fontWeight="800"
          fill={st.text}
          fontFamily="Inter, sans-serif"
        >
          {value}
        </text>
      </svg>
    </button>
  );
};

const Keycap: React.FC<{ k: string; className?: string }> = ({ k, className = '' }) => (
  <kbd
    className={`hidden sm:inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-[5px] border border-current/25 text-[10px] font-semibold opacity-70 font-sans ${className}`}
  >
    {k}
  </kbd>
);

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A card that slides in from the shoe the first time it appears on the felt. */
const DealtCard: React.FC<{
  dealt: Dealt;
  roundId: number;
  shoeRef: React.RefObject<HTMLDivElement | null>;
  seen: React.MutableRefObject<Set<string>>;
  faceDown?: boolean;
  flip?: boolean;
  className: string;
  dimmed?: boolean;
  recent?: boolean;
}> = ({ dealt, roundId, shoeRef, seen, faceDown, flip, className, dimmed, recent }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const key = `${roundId}:${dealt.seq}`;
    if (seen.current.has(key)) return;
    seen.current.add(key);
    const el = ref.current;
    const shoe = shoeRef.current;
    if (!el || !shoe || prefersReducedMotion() || typeof el.animate !== 'function') return;
    const a = el.getBoundingClientRect();
    const b = shoe.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) rotate(-28deg) scale(0.72)`, opacity: 0.4 },
        { transform: 'translate(0, 0) rotate(0) scale(1)', opacity: 1 },
      ],
      { duration: 430, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' },
    );
  }, [dealt.seq, roundId, shoeRef, seen]);

  return (
    <div ref={ref} className={`relative shrink-0 ${className}`} style={{ perspective: 800 }}>
      {flip !== undefined ? (
        // Dealer hole card: both faces, turned over with a 3D flip
        <div
          className="relative w-full"
          style={{
            transformStyle: 'preserve-3d',
            transition: 'transform 520ms cubic-bezier(0.3, 0.7, 0.2, 1)',
            transform: flip ? 'rotateY(180deg)' : 'rotateY(0deg)',
          }}
        >
          <div style={{ backfaceVisibility: 'hidden' }}>
            <PlayingCard faceDown className="w-full" />
          </div>
          <div className="absolute inset-0" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}>
            <PlayingCard card={dealt.c} className="w-full" dimmed={dimmed} recent={recent} />
          </div>
        </div>
      ) : (
        <PlayingCard card={dealt.c} faceDown={faceDown} className="w-full" dimmed={dimmed} recent={recent} />
      )}
    </div>
  );
};

const TotalPill: React.FC<{ label: string; tone?: 'plain' | 'bust' | 'best' }> = ({ label, tone = 'plain' }) => (
  <span
    className={`inline-flex items-center justify-center min-w-[38px] h-[24px] px-2.5 rounded-full text-[13px] font-bold tabular-nums shadow-[0_2px_6px_rgba(0,0,0,0.35)] ${
      tone === 'bust'
        ? 'bg-rose-600 text-white'
        : tone === 'best'
          ? 'bg-cyan-300 text-slate-950'
          : 'bg-black/55 text-slate-50 ring-1 ring-white/10'
    }`}
  >
    {label}
  </span>
);

const RESULT_TONE: Record<HandResult, string> = {
  blackjack: 'bg-gradient-to-b from-cyan-200 to-cyan-400 text-slate-950',
  win: 'bg-emerald-500 text-white',
  push: 'bg-slate-200 text-slate-900',
  lose: 'bg-rose-600 text-white',
  bust: 'bg-rose-600 text-white',
  surrender: 'bg-slate-600 text-slate-50',
};

const ACTIONS: { key: PlayerAction; label: string; hotkey: string }[] = [
  { key: 'hit', label: '히트', hotkey: 'H' },
  { key: 'stand', label: '스탠드', hotkey: 'S' },
  { key: 'double', label: '더블', hotkey: 'D' },
  { key: 'split', label: '스플릿', hotkey: 'P' },
  { key: 'surrender', label: '서렌더', hotkey: 'R' },
];
const ACTION_NAME: Record<PlayerAction, string> = {
  hit: '히트',
  stand: '스탠드',
  double: '더블',
  split: '스플릿',
  surrender: '서렌더',
};

/** The felt's printed rules arc. */
const FeltPrint: React.FC = () => (
  <svg viewBox="0 0 800 170" className="w-full max-w-[640px] mx-auto pointer-events-none select-none" aria-hidden>
    <defs>
      <path id="bj-arc-1" d="M60 26 Q400 156 740 26" />
      <path id="bj-arc-2" d="M110 70 Q400 196 690 70" />
    </defs>
    <path d="M40 40 Q400 176 760 40" fill="none" stroke="#e1c27f" strokeOpacity="0.24" strokeWidth="1.5" />
    <path d="M80 86 Q400 222 720 86" fill="none" stroke="#e1c27f" strokeOpacity="0.14" strokeWidth="1" />
    <text fontSize="30" fontWeight="700" letterSpacing="7" fill="#f0dca8" fillOpacity="0.55" fontFamily="'Noto Serif KR', Georgia, serif">
      <textPath href="#bj-arc-1" startOffset="50%" textAnchor="middle">
        BLACKJACK PAYS 3 TO 2
      </textPath>
    </text>
    <text fontSize="14.5" fontWeight="600" letterSpacing="3.5" fill="#f0dca8" fillOpacity="0.42" fontFamily="Inter, sans-serif">
      <textPath href="#bj-arc-2" startOffset="50%" textAnchor="middle">
        DEALER STANDS ON ALL 17 · INSURANCE PAYS 2 TO 1
      </textPath>
    </text>
  </svg>
);

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const IconBulb = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" />
  </svg>
);
const IconCount = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="4" y="3.5" width="11" height="15" rx="2" />
    <path d="M9 7.5v6M6 10.5h6M18 8v12.5H9" />
  </svg>
);
const IconReset = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" />
  </svg>
);

/* ------------------------------------------------------------------ */
/* Game screen                                                         */
/* ------------------------------------------------------------------ */

type CountMode = 'off' | 'show' | 'quiz';

interface SavedUi {
  hint?: boolean;
  count?: CountMode;
}

const fmtCount = (n: number, digits = 0) => {
  const v = digits ? Math.round(n * 10) / 10 : Math.round(n);
  const t = Math.abs(v).toFixed(digits);
  return v > 0 ? `+${t}` : v < 0 ? `−${t}` : digits ? '0.0' : '0';
};

/** Reading of the true count for the practice panel. */
function countMood(tc: number): { label: string; tone: string } {
  if (tc >= 2) return { label: '플레이어에게 유리한 슈', tone: 'text-emerald-200' };
  if (tc <= -2) return { label: '딜러에게 유리한 슈', tone: 'text-rose-200' };
  return { label: '중립에 가까운 슈', tone: 'text-slate-300' };
}

/** Compact Hi-Lo readout on the felt (practice mode hides it until tapped). */
const CountBadge: React.FC<{ info: CountInfo; mode: CountMode; revealed: boolean; onReveal: () => void }> = ({ info, mode, revealed, onReveal }) => {
  const hidden = mode === 'quiz' && !revealed;
  return (
    <button
      type="button"
      onClick={onReveal}
      disabled={mode !== 'quiz'}
      aria-label={hidden ? '카운트 확인' : `러닝 카운트 ${fmtCount(info.running)}, 트루 카운트 ${fmtCount(info.trueCount, 1)}`}
      className={`pointer-events-auto flex items-center gap-1.5 px-2 py-[3px] rounded-full bg-black/45 ring-1 ring-white/10 text-[10px] sm:text-[11px] tabular-nums leading-none ${
        mode === 'quiz' ? 'cursor-pointer hover:bg-black/60' : 'cursor-default'
      }`}
    >
      <span className="text-emerald-50/60 font-semibold tracking-wider">RC</span>
      <b className="text-slate-50 font-semibold min-w-[1.4em] text-right">{hidden ? '?' : fmtCount(info.running)}</b>
      <span className="w-px h-2.5 bg-white/15" />
      <span className="text-emerald-50/60 font-semibold tracking-wider">TC</span>
      <b className={`font-semibold min-w-[2em] text-right ${hidden ? 'text-slate-50' : info.trueCount >= 2 ? 'text-emerald-200' : info.trueCount <= -2 ? 'text-rose-200' : 'text-slate-50'}`}>
        {hidden ? '?' : fmtCount(info.trueCount, 1)}
      </b>
    </button>
  );
};

const roundCards = (r: Round): Dealt[] => [...r.dealer, ...r.hands.flatMap((h) => h.cards)];

const BlackjackGame: React.FC<CardGameProps> = ({ gameId, savedSession, onSaveSession, onRecordResult, onToast, onExit }) => {
  const initial = useMemo(() => {
    const parsed = parseSaved(savedSession);
    const ui = (typeof savedSession === 'object' && savedSession && (savedSession as { ui?: SavedUi }).ui) || {};
    const count: CountMode = ui.count === 'show' || ui.count === 'quiz' ? ui.count : 'off';
    return { game: parsed ?? createGame(), hint: ui.hint === true, count };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [game, setGame] = useState<GameState>(initial.game);
  const [hint, setHint] = useState(initial.hint);
  const [countMode, setCountMode] = useState<CountMode>(initial.count);
  const [revealAt, setRevealAt] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const gameRef = useRef(game);

  // How far into the current round's deal sequence the felt has caught up
  const [shown, setShown] = useState(() => ({ id: initial.game.round?.id ?? 0, seq: initial.game.round?.seq ?? 0 }));
  const seen = useRef<Set<string>>(new Set());
  const announced = useRef<Set<number>>(new Set());
  const shoeRef = useRef<HTMLDivElement | null>(null);

  // Restored cards are already on the felt: don't fly them in again
  useState(() => {
    const r = initial.game.round;
    if (r) {
      for (const d of roundCards(r)) seen.current.add(`${r.id}:${d.seq}`);
      announced.current.add(r.id);
    }
    return null;
  });

  const round = game.round;
  const shownSeq = round && shown.id === round.id ? shown.seq : 0;
  const animating = !!round && shownSeq < round.seq;
  const holeUp = !!round && round.holeSeq !== null && shownSeq >= round.holeSeq;

  /* persistence ---------------------------------------------------- */
  const saveRef = useRef(onSaveSession);
  saveRef.current = onSaveSession;
  useEffect(() => {
    saveRef.current({ ...game, ui: { hint, count: countMode } satisfies SavedUi });
  }, [game, hint, countMode]);

  /* commit + result recording ------------------------------------- */
  const recordRef = useRef(onRecordResult);
  recordRef.current = onRecordResult;
  const commit = useCallback((next: GameState) => {
    const prev = gameRef.current;
    if (next === prev) return false;
    gameRef.current = next;
    setGame(next);
    const r = next.round;
    if (r && r.phase === 'settled' && r.result && !(prev.round?.id === r.id && prev.round.phase === 'settled')) {
      recordRef.current({ outcome: r.result.outcome, summary: r.result.summary, moves: 1 });
    }
    return true;
  }, []);

  /* deal animation clock ------------------------------------------- */
  useEffect(() => {
    if (!round || !animating) return;
    const next = shownSeq + 1;
    let delay = 360;
    if (next === 1) delay = round.reshuffled ? 1500 : 120;
    else if (round.holeSeq !== null && next === round.holeSeq) delay = 520;
    else if (round.holeSeq !== null && shownSeq === round.holeSeq) delay = 720;
    else if (round.holeSeq !== null && next > round.holeSeq) delay = 600;
    const t = window.setTimeout(() => {
      sound.play(round.holeSeq === next ? 'place' : 'deal');
      setShown({ id: round.id, seq: next });
    }, delay);
    return () => window.clearTimeout(t);
  }, [round, animating, shownSeq]);

  // Outcome sound once the felt shows the settled round
  useEffect(() => {
    if (!round || animating || round.phase !== 'settled' || !round.result) return;
    if (announced.current.has(round.id)) return;
    announced.current.add(round.id);
    const t = window.setTimeout(() => {
      const res = round.result!;
      sound.play(res.net > 0 ? 'win' : res.net < 0 ? 'lose' : 'chip');
    }, 180);
    return () => window.clearTimeout(t);
  }, [round, animating]);

  /* actions --------------------------------------------------------- */
  const busy = animating;
  const betting = isBetting(game) && !busy;
  const legal = busy ? legalActions({ ...game, round: null }) : legalActions(game);
  const advice = !busy && hint ? adviseCurrent(game) : null;
  const broke = betting && isBroke(game);

  const doChip = (v: number) => {
    if (!betting) return;
    if (commit(addChip(gameRef.current, v))) sound.play('chip');
  };
  const doClear = () => {
    if (betting && commit(clearBet(gameRef.current))) sound.play('click');
  };
  const doRebet = (mult: number) => {
    if (betting && commit(rebet(gameRef.current, mult))) sound.play('chip');
  };
  const doDeal = () => {
    if (!isBetting(gameRef.current) || busy) return;
    let s = gameRef.current;
    if (s.pendingBet === 0) s = rebet(s, 1);
    if (s.pendingBet < MIN_BET) {
      sound.play('illegal');
      return;
    }
    commit(deal(s));
  };
  const doAct = (a: PlayerAction) => {
    if (busy) return;
    if (!legalActions(gameRef.current)[a]) {
      sound.play('illegal');
      return;
    }
    if (a === 'double' || a === 'split') sound.play('chip');
    commit(act(gameRef.current, a));
  };
  const doInsurance = (take: boolean) => {
    if (busy) return;
    if (take) sound.play('chip');
    commit(resolveInsurance(gameRef.current, take));
  };
  const doRebuy = () => {
    if (commit(rebuy(gameRef.current))) {
      sound.play('chip');
      onToast('success', `${formatChips(START_BANKROLL)}칩을 다시 받았습니다`);
    }
  };
  const doReset = () => {
    setConfirmReset(false);
    const cur = gameRef.current;
    const fresh = createGame();
    seen.current.clear();
    commit({ ...fresh, shoe: cur.shoe, nextId: cur.nextId, round: null });
    onToast('info', `칩을 ${formatChips(START_BANKROLL)}으로 초기화했습니다`);
  };

  /* keyboard -------------------------------------------------------- */
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (document.querySelector('[role="dialog"]')) return;
    const k = e.key.toLowerCase();
    if ((k === 'enter' || k === ' ') && t?.tagName === 'BUTTON') return; // the focused button handles it
    const r = gameRef.current.round;
    if (r && r.phase === 'player') {
      const map: Record<string, PlayerAction> = { h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender' };
      if (map[k]) {
        e.preventDefault();
        doAct(map[k]);
      }
      return;
    }
    if (r && r.phase === 'insurance') {
      if (k === 'i' || k === 'y') doInsurance(true);
      if (k === 'n') doInsurance(false);
      return;
    }
    if (k === 'enter' || k === ' ') {
      e.preventDefault();
      doDeal();
    } else if (k === 'c' || k === 'backspace') doClear();
    else if (k === 'b') doRebet(1);
    else if (['1', '2', '3', '4'].includes(k)) doChip(CHIP_VALUES[Number(k) - 1]);
  };
  useEffect(() => {
    // Drop focus left on the nav button that opened the game, so Enter deals instead of re-clicking it
    const a = document.activeElement as HTMLElement | null;
    if (a && a.tagName === 'BUTTON') a.blur();
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  /* derived view ---------------------------------------------------- */
  const visible = (cards: Dealt[]) => cards.filter((d) => d.seq <= shownSeq);
  const dealerCards = round ? visible(round.dealer) : [];
  const dealerKnown = round ? dealerCards.filter((_, i) => i !== 1 || holeUp) : [];
  const settledView = !!round && round.phase === 'settled' && !busy;

  let status: { label: string; tone: 'mine' | 'ai' | 'over' | 'idle' };
  if (!round || (round.phase === 'settled' && !busy)) {
    status = settledView ? { label: '라운드 종료', tone: 'over' } : { label: '베팅하세요', tone: 'idle' };
  } else if (busy) {
    status = holeUp || round.phase === 'settled' ? { label: '딜러 차례', tone: 'ai' } : { label: '딜링 중', tone: 'ai' };
  } else if (round.phase === 'insurance') {
    status = { label: '보험 선택', tone: 'mine' };
  } else {
    status = { label: round.hands.length > 1 ? `내 차례 · ${round.active + 1}번 핸드` : '내 차례', tone: 'mine' };
  }

  const multi = !!round && round.hands.length > 1;
  const cardW = multi ? 'w-[50px] sm:w-[66px] lg:w-[74px]' : 'w-[64px] sm:w-[84px] lg:w-[94px]';
  const overlap = multi ? '-ml-[32px] sm:-ml-[42px] lg:-ml-[47px]' : '-ml-[38px] sm:-ml-[50px] lg:-ml-[56px]';
  const dealerW = 'w-[64px] sm:w-[84px] lg:w-[94px]';
  const dealerOverlap = '-ml-[30px] sm:-ml-[40px] lg:-ml-[44px]';

  const shoeLeft = game.shoe.cards.length;

  // Hi-Lo count of what the felt actually shows (cards still flying in and the hole card are unseen)
  const counting = countMode !== 'off';
  const count = useMemo(() => {
    if (!counting) return null;
    const hidden = round
      ? roundCards(round)
          .filter((d) => d.seq > shownSeq || (d.seq === round.dealer[1]?.seq && !holeUp))
          .map((d) => d.c)
      : [];
    return countInfo(game.shoe, hidden);
  }, [counting, game.shoe, round, shownSeq, holeUp]);
  const countKey = `${round?.id ?? 0}:${shownSeq}`;
  const revealed = revealAt === countKey;
  const lastBet = game.lastBet;
  const canRebet = betting && lastBet >= MIN_BET && maxBet(game) >= MIN_BET;

  /* felt sections ---------------------------------------------------- */
  const dealerZone = (
    <div className="flex flex-col items-center gap-2.5 min-h-[128px] sm:min-h-[160px]">
      <div className="flex items-center gap-2 h-6">
        <span className="text-[11px] font-semibold tracking-[0.22em] text-emerald-100/70">DEALER</span>
        {dealerKnown.length > 0 && (
          <TotalPill
            label={holeUp ? totalLabel(dealerKnown, true) : totalLabel(dealerKnown)}
            tone={handTotal(dealerKnown).bust ? 'bust' : holeUp && round?.dealerBlackjack ? 'best' : 'plain'}
          />
        )}
      </div>
      <div className="flex items-start justify-center min-h-[90px] sm:min-h-[118px] lg:min-h-[132px]">
        {round &&
          dealerCards.map((d, i) => (
            <DealtCard
              key={`${round.id}-${d.seq}`}
              dealt={d}
              roundId={round.id}
              shoeRef={shoeRef}
              seen={seen}
              recent={d.seq === round.seq}
              className={`${dealerW} ${i > 0 ? dealerOverlap : ''}`}
              flip={i === 1 ? holeUp : undefined}
            />
          ))}
      </div>
      {round && !busy && round.phase === 'player' && round.peeked && (
        <span className="text-[11px] text-emerald-50/75 px-2.5 py-0.5 rounded-full bg-black/25 animate-fade-up">
          딜러 피크 — 블랙잭 아님
        </span>
      )}
      {holeUp && round?.dealerBlackjack && (
        <span className="text-[12px] font-bold tracking-[0.14em] text-cyan-200 animate-fade-up">딜러 블랙잭</span>
      )}
      {holeUp && round && !busy && handTotal(round.dealer).bust && (
        <span className="text-[12px] font-bold tracking-[0.14em] text-rose-200 animate-fade-up">딜러 버스트</span>
      )}
    </div>
  );

  const renderHand = (h: Hand, idx: number) => {
    if (!round) return null;
    const cards = visible(h.cards);
    const t = handTotal(cards);
    const isActive = !busy && round.phase === 'player' && round.active === idx;
    const waiting = !busy && round.phase === 'player' && multi && !isActive && !h.done;
    const showResult = settledView && h.result;
    const bj = cards.length === 2 && handIsBlackjack(h) && t.total === 21;
    const dim = multi && round.phase === 'player' && !busy && !isActive;
    const net = h.result ? h.payout - h.bet : 0;
    return (
      <div
        key={idx}
        className={`relative flex flex-col items-center gap-2 px-2.5 sm:px-3.5 pt-3 pb-2.5 rounded-2xl transition-all duration-300 ${
          isActive && multi
            ? 'bg-cyan-300/[0.08] ring-1 ring-cyan-300/60 shadow-[0_0_0_4px_rgba(222,196,134,0.08),0_10px_30px_-12px_rgba(0,0,0,0.6)] -translate-y-1'
            : 'ring-1 ring-transparent'
        } ${dim ? 'opacity-70' : ''}`}
      >
        {multi && (
          <span
            className={`absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-[1px] rounded-full text-[10px] font-semibold whitespace-nowrap ${
              isActive ? 'bg-cyan-300 text-slate-950' : 'bg-black/50 text-slate-300'
            }`}
          >
            {isActive ? `진행 중 · ${idx + 1}` : waiting ? `대기 · ${idx + 1}` : `핸드 ${idx + 1}`}
          </span>
        )}
        <div className="relative flex items-start justify-center min-h-[80px] sm:min-h-[100px]">
          <div
            className={`flex items-start transition-[filter] duration-500 ${
              showResult && (h.result === 'lose' || h.result === 'bust' || h.result === 'surrender') ? 'brightness-[0.6] saturate-[0.6]' : ''
            }`}
          >
          {cards.map((d, i) => (
            <DealtCard
              key={`${round.id}-${d.seq}`}
              dealt={d}
              roundId={round.id}
              shoeRef={shoeRef}
              seen={seen}
              recent={d.seq === round.seq}
              className={`${cardW} ${i > 0 ? overlap : ''} ${h.doubled && i === 2 ? 'rotate-[7deg] translate-y-1.5' : ''}`}
            />
          ))}
          </div>
          {showResult && h.result && (
            <span
              className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 whitespace-nowrap px-3 py-1 rounded-full text-[12px] sm:text-[13px] font-bold shadow-[0_6px_16px_-4px_rgba(0,0,0,0.6)] animate-fade-up ${RESULT_TONE[h.result]}`}
            >
              {RESULT_LABEL[h.result]}
              {h.result !== 'push' && <span className="ml-1.5 tabular-nums opacity-90">{signed(net)}</span>}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 h-6">
          {cards.length > 0 && (
            <TotalPill
              label={bj ? 'BJ' : totalLabel(cards, h.done || t.total === 21)}
              tone={t.bust ? 'bust' : bj || t.total === 21 ? 'best' : 'plain'}
            />
          )}
        </div>
        <div className="flex items-end gap-1.5">
          <ChipStack amount={h.bet} label={`${formatChips(h.bet)}${h.doubled ? ' · 더블' : ''}`} />
        </div>
      </div>
    );
  };

  const playerZone = round ? (
    <div className="flex flex-wrap items-end justify-center gap-x-2 sm:gap-x-5 gap-y-4">
      {round.hands.map(renderHand)}
      {round.insurance > 0 && (
        <div className="flex flex-col items-center gap-1 self-center">
          <ChipStack amount={round.insurance} label={`보험 ${formatChips(round.insurance)}`} />
        </div>
      )}
    </div>
  ) : (
    // Betting circle
    <div className="flex flex-col items-center">
      <div
        className={`relative w-[150px] h-[104px] sm:w-[190px] sm:h-[128px] rounded-[50%] flex items-center justify-center transition-colors ${
          game.pendingBet > 0 ? 'bg-black/15' : 'bg-black/10'
        }`}
        style={{
          boxShadow: 'inset 0 0 0 2px rgba(225,194,127,0.45), inset 0 0 0 7px rgba(0,0,0,0.12), inset 0 0 0 8px rgba(225,194,127,0.18)',
        }}
      >
        {game.pendingBet > 0 ? (
          <ChipStack amount={game.pendingBet} label={formatChips(game.pendingBet)} className="animate-fade-up" />
        ) : (
          <div className="text-center">
            <div className="text-[11px] font-semibold tracking-[0.3em] text-cyan-100/60">BET</div>
            <div className="text-[11px] text-emerald-100/60 mt-1">
              {MIN_BET}–{MAX_BET}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  /* bottom controls -------------------------------------------------- */
  let controls: React.ReactNode = null;
  if (broke) {
    controls = (
      <div className="flex flex-col items-center gap-3 text-center animate-fade-up">
        <div>
          <div className="font-display text-lg font-bold text-slate-50">칩이 모두 떨어졌습니다</div>
          <div className="text-[13px] text-emerald-50/70 mt-1">무료로 {formatChips(START_BANKROLL)}칩을 다시 받아 계속할 수 있습니다.</div>
        </div>
        <button
          type="button"
          onClick={doRebuy}
          className="px-6 py-2.5 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer shadow-[0_8px_20px_-8px_rgba(0,0,0,0.7)]"
        >
          {formatChips(START_BANKROLL)}칩 다시 받기
        </button>
      </div>
    );
  } else if (betting) {
    const cap = maxBet(game);
    controls = (
      <div className="flex flex-col items-center gap-3 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3">
          {CHIP_VALUES.map((v, i) => (
            <ChipButton key={v} value={v} hotkey={String(i + 1)} disabled={game.pendingBet >= cap || v > cap} onClick={() => doChip(v)} />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={doClear}
            disabled={game.pendingBet === 0}
            className="px-3.5 py-2 rounded-full text-[13px] font-medium text-slate-100 bg-black/30 hover:bg-black/45 ring-1 ring-white/10 cursor-pointer disabled:opacity-35 disabled:pointer-events-none"
          >
            지우기
          </button>
          <button
            type="button"
            onClick={() => doRebet(1)}
            disabled={!canRebet}
            className="px-3.5 py-2 rounded-full text-[13px] font-medium text-slate-100 bg-black/30 hover:bg-black/45 ring-1 ring-white/10 cursor-pointer disabled:opacity-35 disabled:pointer-events-none"
          >
            리벳{lastBet > 0 && <span className="ml-1 tabular-nums text-slate-300">{formatChips(Math.min(lastBet, cap))}</span>}
          </button>
          <button
            type="button"
            onClick={() => doRebet(2)}
            disabled={!canRebet}
            className="px-3.5 py-2 rounded-full text-[13px] font-medium text-slate-100 bg-black/30 hover:bg-black/45 ring-1 ring-white/10 cursor-pointer disabled:opacity-35 disabled:pointer-events-none"
          >
            2배{lastBet > 0 && <span className="ml-1 tabular-nums text-slate-300">{formatChips(Math.min(lastBet * 2, cap))}</span>}
          </button>
          <button
            type="button"
            onClick={doDeal}
            disabled={game.pendingBet === 0 && !canRebet}
            className="ml-1 inline-flex items-center gap-2 pl-5 pr-4 py-2 rounded-full bg-gradient-to-b from-cyan-200 to-cyan-400 hover:from-cyan-100 hover:to-cyan-300 text-slate-950 text-[14px] font-bold cursor-pointer shadow-[0_8px_22px_-8px_rgba(208,173,98,0.8)] disabled:opacity-35 disabled:pointer-events-none"
          >
            {game.pendingBet > 0 ? (
              <>
                딜 <span className="tabular-nums font-semibold">{formatChips(game.pendingBet)}</span>
              </>
            ) : lastBet === 0 ? (
              '딜'
            ) : (
              <>
                같은 베팅으로 딜 <span className="tabular-nums font-semibold">{lastBet > 0 ? formatChips(Math.min(lastBet, cap)) : ''}</span>
              </>
            )}
            <Keycap k="↵" className="text-slate-900" />
          </button>
        </div>
      </div>
    );
  } else if (round && !busy && round.phase === 'insurance') {
    const playerBJ = handIsBlackjack(round.hands[0]);
    controls = (
      <div className="flex flex-col items-center gap-3 animate-fade-up text-center">
        <div className="text-[13px] sm:text-sm text-slate-100">
          딜러가 <b className="text-cyan-200">에이스</b>를 보여줍니다.{' '}
          {playerBJ ? '이븐 머니(보험)를 받을까요?' : '보험을 거시겠습니까?'}
          <span className="block text-[12px] text-emerald-50/65 mt-0.5">
            보험 {formatChips(insuranceCost(round))}칩 · 딜러 블랙잭이면 2:1 지급
          </span>
        </div>
        {hint && <div className="text-[12px] text-cyan-200">추천: 보험 거절 — 기본 전략은 보험을 받지 않습니다</div>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => doInsurance(true)}
            disabled={!legal.insurance}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-black/35 hover:bg-black/50 ring-1 ring-white/15 text-slate-50 text-sm font-semibold cursor-pointer disabled:opacity-35 disabled:pointer-events-none"
          >
            {playerBJ ? '이븐 머니' : '보험'} <Keycap k="I" />
          </button>
          <button
            type="button"
            onClick={() => doInsurance(false)}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer ${
              hint ? 'ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#1f4a36]' : ''
            }`}
          >
            거절 <Keycap k="N" className="text-slate-900" />
          </button>
        </div>
      </div>
    );
  } else if (round && round.phase === 'player') {
    controls = (
      <div className="flex flex-col items-center gap-2.5 w-full">
        <div className="h-5 text-[12px] sm:text-[13px] text-center">
          {advice && !busy && (
            <span className="text-cyan-100 animate-fade-up inline-flex items-center gap-1.5">
              <IconBulb className="w-3.5 h-3.5" />
              추천 <b className="text-cyan-200">{ACTION_NAME[advice.action]}</b>
              <span className="text-emerald-50/65">· {advice.reason.split(' — ')[0]}</span>
            </span>
          )}
        </div>
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2 w-full max-w-[560px]">
          {ACTIONS.map((a) => {
            const ok = !busy && legal[a.key];
            const rec = advice?.action === a.key;
            const primary = a.key === 'hit' || a.key === 'stand';
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => doAct(a.key)}
                disabled={!ok}
                className={`relative flex items-center justify-center gap-1.5 h-11 sm:h-12 rounded-xl sm:rounded-2xl text-[13px] sm:text-[15px] font-semibold transition-all cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
                  primary
                    ? 'bg-slate-50 hover:bg-white text-slate-950 shadow-[0_8px_20px_-10px_rgba(0,0,0,0.8)]'
                    : 'bg-black/35 hover:bg-black/50 text-slate-50 ring-1 ring-white/12'
                } ${rec ? 'ring-2! ring-cyan-300! shadow-[0_0_0_4px_rgba(222,196,134,0.18),0_8px_20px_-10px_rgba(0,0,0,0.8)]' : ''}`}
              >
                {a.label}
                <Keycap k={a.hotkey} className={primary ? 'text-slate-900' : ''} />
                {rec && (
                  <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 rounded-full bg-cyan-300 text-slate-950 text-[9px] font-bold leading-[15px]">
                    추천
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  /* round banner ------------------------------------------------------ */
  const res = settledView ? round!.result : null;
  const banner = res ? (
    <div
      key={round!.id}
      className={`animate-fade-up inline-flex items-center gap-3 pl-4 pr-4 py-2 rounded-full backdrop-blur border shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)] ${
        res.net > 0
          ? 'bg-[#141311]/85 border-cyan-300/40'
          : res.net < 0
            ? 'bg-[#141311]/85 border-rose-400/30'
            : 'bg-[#141311]/85 border-white/15'
      }`}
    >
      <span className="text-[13px] sm:text-sm font-semibold text-slate-100">{res.summary.replace(/\s*[+−±][\d,.]+$/, '')}</span>
      <span
        className={`font-display text-lg sm:text-xl font-bold tabular-nums ${
          res.net > 0 ? 'text-cyan-200' : res.net < 0 ? 'text-rose-300' : 'text-slate-300'
        }`}
      >
        {signed(res.net)}
      </span>
    </div>
  ) : round && round.reshuffled && shownSeq === 0 ? (
    <div
      role="status"
      className="animate-fade-up flex items-center gap-3 pl-3 pr-4 py-2 rounded-2xl sm:rounded-full bg-[#141311]/90 border border-white/15 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)]"
    >
      <span className="relative w-7 h-7 shrink-0" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="absolute inset-y-0.5 left-1 w-[18px] rounded-[3px] bg-[#1d3b2e] ring-1 ring-[#c9a35c]/60 animate-pulse"
            style={{ transform: `rotate(${(i - 1) * 14}deg)`, animationDelay: `${i * 160}ms` }}
          />
        ))}
      </span>
      <span className="leading-tight">
        <span className="block text-[13px] font-semibold text-slate-100">컷 카드 도달 — 새 슈로 셔플합니다</span>
        <span className="block text-[11px] text-slate-400">
          6덱 312장 새로 시작{counting ? ' · 카운트 0으로 초기화' : ''}
        </span>
      </span>
    </div>
  ) : null;

  /* shoe + discard ------------------------------------------------------ */
  const dealtFrac = 1 - shoeLeft / game.shoe.size;
  const shoe = (
    <div className="absolute top-3 right-3 sm:top-5 sm:right-5 flex flex-col items-end gap-1.5 z-[2] pointer-events-none">
      <div
        ref={shoeRef}
        className="relative w-[58px] h-[46px] sm:w-[78px] sm:h-[58px] rounded-lg bg-gradient-to-b from-[#2a221a] to-[#15110d] ring-1 ring-white/10 shadow-[0_8px_18px_-6px_rgba(0,0,0,0.7)] overflow-hidden"
        title={`슈에 ${shoeLeft}장 남음`}
      >
        <div className="absolute left-1.5 right-1.5 top-1.5 bottom-3 flex">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="absolute inset-y-0" style={{ left: `${i * 9}%`, right: `${(3 - i) * 4}%` }}>
              <div className="w-full h-full rounded-[3px] bg-[#1d3b2e] ring-1 ring-[#c9a35c]/50" />
            </div>
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 h-3 bg-black/50 flex items-center px-1.5">
          <div className="relative flex-1 h-[3px] rounded-full bg-white/10 overflow-hidden">
            <div className="absolute inset-y-0 left-0 bg-cyan-300/80" style={{ width: `${(1 - dealtFrac) * 100}%` }} />
          </div>
        </div>
      </div>
      <span className="text-[10px] sm:text-[11px] font-medium text-emerald-50/70 tabular-nums">슈 {shoeLeft}장</span>
      {count && (
        <div className="hidden sm:block">
          <CountBadge info={count} mode={countMode} revealed={revealed} onReveal={() => setRevealAt(countKey)} />
        </div>
      )}
    </div>
  );
  const discard = (
    <div className="absolute top-3 left-3 sm:top-5 sm:left-5 flex flex-col items-start gap-1.5 z-[2] pointer-events-none">
      <div className="relative w-[44px] h-[46px] sm:w-[58px] sm:h-[58px] rounded-lg bg-black/20 ring-1 ring-white/10 flex items-end justify-center pb-1.5" aria-hidden>
        <div
          className="w-[70%] rounded-[3px] bg-gradient-to-b from-[#f2ead8] to-[#d9ceb5] shadow-[0_1px_0_rgba(0,0,0,0.3)]"
          style={{
            height: `${Math.max(2, Math.round(dealtFrac * 34))}px`,
            backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.13) 0 1px, transparent 1px 3px)',
          }}
        />
      </div>
      <span className="text-[10px] sm:text-[11px] font-medium text-emerald-50/70">버림패</span>
      <span className="lg:hidden mt-1 px-2 py-0.5 rounded-full bg-black/40 text-[11px] text-slate-300 tabular-nums">
        보유 <b className="text-slate-50 font-semibold">{formatChips(game.bankroll - game.pendingBet)}</b>
      </span>
      {count && (
        <div className="sm:hidden relative z-[2]">
          <CountBadge info={count} mode={countMode} revealed={revealed} onReveal={() => setRevealAt(countKey)} />
        </div>
      )}
    </div>
  );

  const table = (
    <div
      className="relative flex-1 flex flex-col px-3 sm:px-6 pt-4 sm:pt-6 pb-4 sm:pb-6"
      // Mouse clicks don't park focus on felt buttons, so Enter/Space stay free for the deal shortcut
      onMouseDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) e.preventDefault();
      }}
    >
      {shoe}
      {discard}
      <div className="relative z-[1] pt-1">{dealerZone}</div>
      <div className="relative flex-1 flex flex-col items-center justify-center min-h-[86px] -mt-1">
        <div className={`absolute inset-x-0 top-1/2 -translate-y-1/2 transition-opacity duration-500 ${banner ? 'opacity-30' : 'opacity-90'}`}>
          <FeltPrint />
        </div>
        <div className="relative z-10 min-h-[44px] flex items-center">{banner}</div>
      </div>
      <div className="relative z-[1] flex flex-col items-center gap-4 sm:gap-6">
        {playerZone}
        <div className="w-full min-h-[96px] flex items-end justify-center">{controls}</div>
      </div>
    </div>
  );

  /* side panel ---------------------------------------------------------- */
  const st = game.stats;
  const decided = st.wins + st.losses;
  const inPlay = round && round.phase !== 'settled' ? round.hands.reduce((a, h) => a + h.bet, 0) + round.insurance : 0;
  const cutFrac = 1 - game.shoe.cut / game.shoe.size;
  const panel = (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] text-slate-500">보유 칩</div>
          <div className="font-display text-[34px] leading-none font-bold text-slate-50 tabular-nums mt-1.5">
            {formatChips(game.bankroll - game.pendingBet)}
          </div>
          <div className="mt-2 flex items-center gap-3 text-[12px]">
            <span className="text-slate-400">
              베팅 <b className="text-slate-100 tabular-nums font-semibold">{formatChips(inPlay || game.pendingBet)}</b>
            </span>
            <span className="text-slate-400">
              손익{' '}
              <b className={`tabular-nums font-semibold ${st.net > 0 ? 'text-cyan-200' : st.net < 0 ? 'text-rose-300' : 'text-slate-200'}`}>
                {signed(st.net)}
              </b>
            </span>
          </div>
        </div>
        <ChipStack amount={game.bankroll - game.pendingBet} className="shrink-0 mb-1" />
      </div>

      <div className="rounded-2xl border border-white/[0.06] bg-black/20">
        <div className="grid grid-cols-4 divide-x divide-white/[0.06]">
          {[
            { l: '라운드', v: String(st.rounds), tone: '' },
            { l: '승률', v: decided > 0 ? `${Math.round((st.wins / decided) * 100)}%` : '—', tone: '' },
            { l: '최대 승리', v: st.biggestWin > 0 ? `+${formatChips(st.biggestWin)}` : '—', tone: st.biggestWin > 0 ? 'text-cyan-200' : '' },
            { l: '블랙잭', v: String(st.blackjacks), tone: '' },
          ].map((x) => (
            <div key={x.l} className="py-2.5 text-center min-w-0">
              <div className={`font-display text-base font-semibold tabular-nums truncate px-1 ${x.tone || 'text-slate-100'}`}>{x.v}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{x.l}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-2 border-t border-white/[0.06] text-[11px] text-slate-400 tabular-nums">
          <span>
            승 <b className="text-slate-200 font-semibold">{st.wins}</b> · 패 <b className="text-slate-200 font-semibold">{st.losses}</b> · 푸시{' '}
            <b className="text-slate-200 font-semibold">{st.pushes}</b>
          </span>
          <span>
            최고 보유 <b className="text-slate-200 font-semibold">{formatChips(st.peak)}</b>
            {st.rebuys > 0 && <span className="text-slate-500"> · 재충전 {st.rebuys}회</span>}
          </span>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-slate-400">슈 잔량</span>
          <span className="text-slate-300 tabular-nums">
            {shoeLeft} <span className="text-slate-500">/ {game.shoe.size}장</span>
          </span>
        </div>
        <div className="relative mt-2 h-1.5 rounded-full bg-white/[0.06]">
          <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan-600 to-cyan-300" style={{ width: `${dealtFrac * 100}%` }} />
          <div className="absolute -top-1 -bottom-1 w-[2px] rounded-full bg-rose-400" style={{ left: `${cutFrac * 100}%` }} title="컷 카드" />
        </div>
        <div className="mt-1.5 text-[11px] text-slate-500">
          {Math.round(dealtFrac * 100)}% 사용 · 컷 카드(빨간 선)에 닿으면 다음 라운드 전에 셔플
        </div>
      </div>

      <button
        type="button"
        onClick={() => setHint((h) => !h)}
        aria-pressed={hint}
        className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl border border-white/[0.06] bg-black/15 hover:bg-black/25 text-left cursor-pointer transition-colors"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <IconBulb className={`w-4 h-4 shrink-0 ${hint ? 'text-cyan-300' : 'text-slate-400'}`} />
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-slate-100">추천 플레이</span>
            <span className="block text-[11px] text-slate-500">기본 전략(6덱 · S17) 기준 정석 표시</span>
          </span>
        </span>
        <span className={`relative w-9 h-5 shrink-0 rounded-full transition-colors ${hint ? 'bg-cyan-400' : 'bg-slate-700'}`}>
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-slate-50 shadow transition-all ${hint ? 'left-[18px]' : 'left-0.5'}`} />
        </span>
      </button>

      <div className={`rounded-2xl border border-white/[0.06] ${counting ? 'bg-black/25' : 'bg-black/15'} transition-colors`}>
        <button
          type="button"
          onClick={() => {
            setCountMode((m) => (m === 'off' ? 'show' : 'off'));
            sound.play('click');
          }}
          aria-pressed={counting}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-2xl hover:bg-black/10 text-left cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <IconCount className={`w-4 h-4 shrink-0 ${counting ? 'text-cyan-300' : 'text-slate-400'}`} />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-slate-100">카드 카운팅 연습</span>
              <span className="block text-[11px] text-slate-500">Hi-Lo 러닝 · 트루 카운트 표시</span>
            </span>
          </span>
          <span className={`relative w-9 h-5 shrink-0 rounded-full transition-colors ${counting ? 'bg-cyan-400' : 'bg-slate-700'}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-slate-50 shadow transition-all ${counting ? 'left-[18px]' : 'left-0.5'}`} />
          </span>
        </button>
        {count && (
          <div className="px-3.5 pb-3.5 -mt-0.5 animate-fade-up">
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { l: '러닝', v: countMode === 'quiz' && !revealed ? '?' : fmtCount(count.running) },
                { l: '트루', v: countMode === 'quiz' && !revealed ? '?' : fmtCount(count.trueCount, 1) },
                { l: '남은 덱', v: count.decksLeft.toFixed(1) },
              ].map((x) => (
                <div key={x.l} className="rounded-xl bg-black/25 py-2 text-center">
                  <div className="font-display text-[17px] leading-none font-semibold text-slate-50 tabular-nums">{x.v}</div>
                  <div className="text-[10.5px] text-slate-500 mt-1">{x.l}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              {countMode === 'quiz' && !revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealAt(countKey)}
                  className="text-[11.5px] font-medium text-cyan-200 hover:text-cyan-100 cursor-pointer"
                >
                  내 카운트와 맞춰 보기
                </button>
              ) : (
                <span className={`text-[11.5px] ${countMood(count.trueCount).tone}`}>{countMood(count.trueCount).label}</span>
              )}
              <div className="flex p-0.5 rounded-lg bg-black/30 ring-1 ring-white/[0.05]" role="radiogroup" aria-label="카운트 표시 방식">
                {(['show', 'quiz'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={countMode === m}
                    onClick={() => setCountMode(m)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      countMode === m ? 'bg-slate-100 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m === 'show' ? '항상 표시' : '가리기'}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500">
              <span className="px-1.5 py-0.5 rounded bg-emerald-400/10 text-emerald-200 tabular-nums">2–6 +1</span>
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-300 tabular-nums">7–9 0</span>
              <span className="px-1.5 py-0.5 rounded bg-rose-400/10 text-rose-200 tabular-nums">10–A −1</span>
              <span className="ml-auto">트루 = 러닝 ÷ 남은 덱</span>
            </div>
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <span className="text-[12px] text-slate-400">최근 라운드</span>
          {game.history.length > 0 && <span className="text-[11px] text-slate-500">최대 {10}개</span>}
        </div>
        {game.history.length === 0 ? (
          <div className="mt-2 py-5 rounded-2xl border border-dashed border-white/[0.08] text-center text-[12px] text-slate-500">
            아직 플레이한 라운드가 없습니다
          </div>
        ) : (
          <ul className="mt-2 divide-y divide-white/[0.05]">
            {game.history.slice(0, 10).map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-2 text-[12.5px]">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${h.net > 0 ? 'bg-cyan-300' : h.net < 0 ? 'bg-rose-400' : 'bg-slate-500'}`} />
                <span className="text-slate-500 tabular-nums w-8 shrink-0">#{h.id}</span>
                <span className="text-slate-300 truncate flex-1">{h.label}</span>
                <span
                  className={`tabular-nums font-semibold shrink-0 ${h.net > 0 ? 'text-cyan-200' : h.net < 0 ? 'text-rose-300' : 'text-slate-400'}`}
                >
                  {signed(h.net)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  const actions: TableAction[] = [
    {
      key: 'hint',
      label: hint ? '추천 끄기' : '추천 켜기',
      icon: <IconBulb className="w-[18px] h-[18px]" />,
      onClick: () => setHint((h) => !h),
      primary: hint,
    },
    {
      key: 'reset',
      label: '칩 초기화',
      icon: <IconReset className="w-[18px] h-[18px]" />,
      onClick: () => setConfirmReset(true),
      disabled: !isBetting(game) || busy,
      danger: true,
    },
  ];

  const rules = (
    <>
      <p>딜러보다 21에 가깝게 만들되 21을 넘기지 않으면 이깁니다. 숫자 카드는 그 숫자, J·Q·K는 10, A는 1 또는 11로 셉니다. A를 11로 셀 수 있는 패는 ‘소프트’로, 두 합계를 함께 표시합니다(예: 7 / 17).</p>
      <ul className="list-disc pl-5 space-y-1.5">
        <li><b className="text-slate-100">슈</b> — 6덱(312장)을 섞어 씁니다. 약 75% 지점의 컷 카드에 닿으면 다음 라운드 전에 새로 셔플합니다.</li>
        <li><b className="text-slate-100">베팅</b> — 칩 5·25·100·500으로 최소 {MIN_BET}, 최대 {MAX_BET}. 시작 칩 {formatChips(START_BANKROLL)}이며, 칩이 {MIN_BET} 미만이 되면 무료로 {formatChips(START_BANKROLL)}칩을 다시 받을 수 있습니다.</li>
        <li><b className="text-slate-100">블랙잭</b> — 처음 두 장이 A와 10점 카드면 블랙잭으로 3:2 지급(100 → +150). 딜러도 블랙잭이면 푸시. 스플릿 후의 21은 블랙잭이 아닙니다.</li>
        <li><b className="text-slate-100">딜러</b> — 16 이하와 소프트 16 이하는 반드시 히트, 소프트 17을 포함한 모든 17 이상에서 스탠드(S17). 업카드가 A나 10점이면 홀 카드를 확인(피크)해 블랙잭이면 즉시 라운드가 끝납니다.</li>
        <li><b className="text-slate-100">보험</b> — 딜러 업카드가 A일 때 베팅의 절반을 걸 수 있으며, 딜러가 블랙잭이면 2:1 지급. 내가 블랙잭이면 ‘이븐 머니’와 같습니다.</li>
        <li><b className="text-slate-100">더블</b> — 처음 두 장(스플릿 후 포함)에서 베팅을 두 배로 하고 카드를 딱 한 장 더 받습니다. 스플릿한 A에서는 불가.</li>
        <li><b className="text-slate-100">스플릿</b> — 점수가 같은 두 장(10·J·Q·K끼리 포함)은 둘로 나눌 수 있고, 최대 3번(4핸드)까지. A를 나누면 각각 한 장씩만 받고 다시 나눌 수 없습니다.</li>
        <li><b className="text-slate-100">서렌더</b> — 레이트 서렌더. 딜러의 블랙잭 확인 후, 처음 두 장(스플릿 전)에서만 베팅 절반을 돌려받고 포기합니다.</li>
        <li><b className="text-slate-100">정산</b> — 승리 1:1, 푸시는 베팅 반환. 버스트하면 딜러 결과와 관계없이 집니다. 금액은 0.5칩 단위까지 계산합니다.</li>
        <li><b className="text-slate-100">카드 카운팅 연습</b> — 켜면 셔플 이후 보인 카드의 Hi-Lo 러닝 카운트(2–6은 +1, 7–9는 0, 10·J·Q·K·A는 −1)와, 이를 남은 덱 수로 나눈 트루 카운트를 보여 줍니다. 딜러의 홀 카드는 공개될 때 셉니다. ‘가리기’를 고르면 숫자를 감춰 두었다가 눌러서 확인할 수 있습니다. 트루 카운트가 높을수록(+2 이상) 10과 A가 많이 남아 플레이어에게 유리합니다. 연습용 기능이며 게임 결과에는 영향이 없습니다.</li>
        <li><b className="text-slate-100">추천 플레이</b> — 켜면 6덱·S17·더블 애프터 스플릿·레이트 서렌더 기준의 기본 전략 표를 따라 지금 패의 정석 선택을 표시합니다.</li>
      </ul>
      <div className="rounded-xl bg-black/25 border border-white/[0.06] px-4 py-3">
        <div className="text-[12px] text-slate-400 mb-1.5">단축키</div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
          <span><b className="text-slate-100">H</b> 히트</span>
          <span><b className="text-slate-100">S</b> 스탠드</span>
          <span><b className="text-slate-100">D</b> 더블</span>
          <span><b className="text-slate-100">P</b> 스플릿</span>
          <span><b className="text-slate-100">R</b> 서렌더</span>
          <span><b className="text-slate-100">I / N</b> 보험 / 거절</span>
          <span><b className="text-slate-100">1–4</b> 칩 5·25·100·500</span>
          <span><b className="text-slate-100">Enter</b> 딜 (같은 베팅)</span>
          <span><b className="text-slate-100">B</b> 리벳</span>
          <span><b className="text-slate-100">C</b> 베팅 지우기</span>
        </div>
      </div>
    </>
  );

  return (
    <>
      <CardTableLayout
        gameId={gameId}
        status={status}
        felt="green"
        onExit={onExit}
        table={table}
        panel={panel}
        actions={actions}
        rules={rules}
      />
      <ConfirmDialog
        open={confirmReset}
        title="칩 초기화"
        body={`보유 칩을 ${formatChips(START_BANKROLL)}으로 되돌리고 라운드 기록과 통계를 지웁니다. 앱의 전적 기록은 그대로 남습니다.`}
        confirmLabel="초기화"
        tone="danger"
        onConfirm={doReset}
        onCancel={() => setConfirmReset(false)}
      />
    </>
  );
};

export default BlackjackGame;
