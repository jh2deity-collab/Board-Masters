import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardGameProps } from '../shared/types';
import { SUITS, SUIT_NAME, cardKey, isRedSuit, type Suit } from '../shared/types';
import { CardTableLayout, type TableAction } from '../shared/CardTableLayout';
import { PlayingCard } from '../shared/PlayingCard';
import { CARD_LEVELS } from '../../engines/ladders';
import { ConfirmDialog, ResultDialog } from '../../components/game/MatchUI';
import { IconFlag, IconRefresh } from '../../components/Icons';
import { sound } from '../../utils/sound';
import {
  BANKRUPT_LIMIT,
  CALL_PENALTY,
  SUIT_SYMBOL,
  type Card,
  type OCLog,
  type OCState,
  activeSeats,
  attackPower,
  canEndChain,
  cardShort,
  drawCards,
  endChain,
  legalPlays,
  newGame,
  playCard,
  resolveCall,
  topCard,
  validateState,
} from './engine';
import { aiCatches, aiDeclares, type AIMove } from './ai';
import { requestCardAI } from '../../utils/cardAiClient';

/* ------------------------------------------------------------------ */
/* Constants                                                            */
/* ------------------------------------------------------------------ */

const SESSION_KIND = 'onecard-v1';
const AI_NAMES = ['하늘', '도윤', '서아'];
const SEAT_TONE = ['#dec486', '#8fb7d9', '#c3a3d6', '#a3c6ad'];
/** How long the human has to declare '원카드' (by AI level — stronger AIs call you out sooner). */
const DECLARE_WINDOW_MS = [4500, 4000, 3500, 3000, 2600];
/** How long an AI waits before declaring (stronger = quicker). */
const AI_DECLARE_DELAY_MS = [1100, 900, 700, 520, 380];
/** Window to catch an AI that forgot to declare. */
const CATCH_WINDOW_MS = 2400;

interface Session {
  kind: typeof SESSION_KIND;
  state: OCState;
  aiCount: number;
}

function readSession(x: unknown): Session | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Partial<Session>;
  if (s.kind !== SESSION_KIND) return null;
  const state = validateState(s.state);
  if (!state || state.over || !state.players[0]?.human) return null;
  const aiCount = typeof s.aiCount === 'number' && s.aiCount >= 1 && s.aiCount <= 3 ? Math.round(s.aiCount) : state.players.length - 1;
  return { kind: SESSION_KIND, state, aiCount };
}

/** Did the human play, draw or take a hit in this game? (Seat 0's log entries are only ever its own actions.) */
const humanActed = (g: OCState) => g.log.some((l) => l.seat === 0 && l.kind !== 'info');

const createGame = (aiCount: number) =>
  newGame({
    players: [{ name: '나', human: true }, ...AI_NAMES.slice(0, aiCount).map((name) => ({ name, human: false }))],
  });

/** Small deterministic hash for stable per-card jitter. */
function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function sortHand(hand: Card[]): { card: Card; index: number }[] {
  const order = (c: Card) =>
    c.kind === 'joker' ? 1000 + (c.color === 'red' ? 1 : 0) : SUITS.indexOf(c.suit) * 100 + (c.rank === 1 ? 14 : c.rank);
  return hand.map((card, index) => ({ card, index })).sort((a, b) => order(a.card) - order(b.card));
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const CSS = `
@keyframes oc-fly { from { opacity: 0; transform: translate(var(--fx), var(--fy)) rotate(var(--fr0)) scale(.8); } to { opacity: 1; transform: translate(0,0) rotate(var(--fr)) scale(1); } }
.oc-fly { animation: oc-fly .42s cubic-bezier(.2,.9,.25,1) both; }
@keyframes oc-draw { from { opacity: 0; transform: translateY(-90px) scale(.85); } to { opacity: 1; transform: none; } }
.oc-draw { animation: oc-draw .45s cubic-bezier(.2,.9,.25,1) both; }
@keyframes oc-pop { 0% { transform: scale(.4); opacity: 0; } 60% { transform: scale(1.12); opacity: 1; } 100% { transform: scale(1); } }
.oc-pop { animation: oc-pop .38s cubic-bezier(.2,.9,.25,1) both; }
@keyframes oc-bubble { 0% { opacity: 0; transform: translate(-50%, 6px) scale(.9); } 12% { opacity: 1; transform: translate(-50%, 0) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -6px); } }
.oc-bubble { animation: oc-bubble 1.6s ease-out both; }
@keyframes oc-spin { to { transform: rotate(360deg); } }
.oc-ring { animation: oc-spin 28s linear infinite; }
.oc-ring.ccw { animation-direction: reverse; }
@keyframes oc-shrink { from { transform: scaleX(1); } to { transform: scaleX(0); } }
.oc-timer { animation: oc-shrink var(--dur) linear both; transform-origin: left; }
@keyframes oc-glow { 0%,100% { box-shadow: 0 0 0 0 var(--glow), 0 10px 30px -10px rgba(0,0,0,.6); } 50% { box-shadow: 0 0 0 10px transparent, 0 10px 30px -10px rgba(0,0,0,.6); } }
.oc-glow { animation: oc-glow 1.1s ease-out infinite; }
@keyframes oc-shake { 0%,100% { transform: translateX(0); } 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }
.oc-shake { animation: oc-shake .25s ease-in-out 2; }
`;

/* ------------------------------------------------------------------ */
/* Small pieces                                                         */
/* ------------------------------------------------------------------ */

const SuitGlyph: React.FC<{ suit: Suit; className?: string }> = ({ suit, className = '' }) => (
  <span className={`${isRedSuit(suit) ? 'text-[#e0736f]' : 'text-slate-50'} ${className}`} aria-hidden>
    {SUIT_SYMBOL[suit]}
  </span>
);

/** Fanned card backs for an opponent. */
const BackFan: React.FC<{ count: number; cardW: number }> = ({ count, cardW }) => {
  const shown = Math.min(count, 12);
  const step = shown > 1 ? Math.min(cardW * 0.42, (cardW * 3.2) / (shown - 1)) : 0;
  const width = cardW + step * Math.max(0, shown - 1);
  const mid = (shown - 1) / 2;
  return (
    <div className="relative" style={{ width: Math.max(width, cardW), height: cardW * 1.4 + 6 }} aria-hidden>
      {Array.from({ length: shown }, (_, i) => (
        <div
          key={i}
          className="absolute top-1 transition-all duration-300"
          style={{
            left: i * step,
            width: cardW,
            transform: `rotate(${(i - mid) * Math.min(7, 50 / Math.max(shown, 1))}deg) translateY(${Math.abs(i - mid) * 1.2}px)`,
            transformOrigin: '50% 130%',
          }}
        >
          <PlayingCard faceDown className="w-full" />
        </div>
      ))}
    </div>
  );
};

interface Bubble {
  id: number;
  seat: number;
  text: string;
  tone: 'brass' | 'rose' | 'jade';
}

const BubbleTag: React.FC<{ b: Bubble; mine?: boolean }> = ({ b, mine }) => (
  <span
    key={b.id}
    className={`oc-bubble pointer-events-none absolute left-1/2 ${mine ? '-top-9' : '-top-3'} z-30 whitespace-nowrap px-2.5 py-1 rounded-full text-[12px] font-bold shadow-lg ${
      b.tone === 'rose'
        ? 'bg-rose-500 text-white'
        : b.tone === 'jade'
          ? 'bg-emerald-400 text-slate-950'
          : 'bg-cyan-300 text-slate-950'
    }`}
  >
    {b.text}
  </span>
);

/* ------------------------------------------------------------------ */
/* Main component                                                       */
/* ------------------------------------------------------------------ */

const OnecardGame: React.FC<CardGameProps> = ({
  gameId,
  level,
  onChangeLevel,
  savedSession,
  onSaveSession,
  onRecordResult,
  onToast,
  onExit,
}) => {
  const restored = useMemo(() => readSession(savedSession), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [game, setGameState] = useState<OCState>(() => restored?.state ?? createGame(restored?.aiCount ?? 1));
  const [aiCount, setAiCount] = useState<number>(restored?.aiCount ?? game.players.length - 1);
  const [suitPickFor, setSuitPickFor] = useState<number | null>(null);
  const [catchWindow, setCatchWindow] = useState<{ seat: number; id: number } | null>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [resultDismissed, setResultDismissed] = useState(false);
  const [confirm, setConfirm] = useState<null | 'new' | 'resign'>(null);
  const [copied, setCopied] = useState(false);
  const [shakeKey, setShakeKey] = useState<string | null>(null);

  const gameRef = useRef(game);
  gameRef.current = game;
  const levelRef = useRef(level);
  levelRef.current = level;
  const recordedRef = useRef<string | null>(null);
  const bubbleId = useRef(0);

  const spec = CARD_LEVELS.onecard!;
  const levelText = `${spec.label(level)} ${spec.tier(level)}`;

  const toastedRef = useRef(false);
  useEffect(() => {
    if (restored && !toastedRef.current) {
      toastedRef.current = true;
      onToast('info', '진행 중이던 원카드 판을 이어서 합니다');
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const say = useCallback((seat: number, text: string, tone: Bubble['tone'] = 'brass') => {
    const id = ++bubbleId.current;
    setBubbles((bs) => [...bs.filter((b) => b.seat !== seat), { id, seat, text, tone }]);
    window.setTimeout(() => setBubbles((bs) => bs.filter((b) => b.id !== id)), 1700);
  }, []);

  /** Apply a new state and give feedback for what just happened. */
  const commit = useCallback(
    (prev: OCState, next: OCState) => {
      setGameState(next);
      const last = next.last;
      if (!last || last.seq === prev.last?.seq) return;
      if (last.kind === 'play' && last.card) {
        const power = attackPower(last.card);
        sound.play(power ? 'capture' : 'place');
        const c = last.card;
        if (power) say(last.seat, prev.attack > 0 ? `반격 +${prev.attack + power}` : `공격 +${power}`, 'rose');
        else if (c.kind === 'std' && c.rank === 7 && next.suit) say(last.seat, `${SUIT_SYMBOL[next.suit]} ${SUIT_NAME[next.suit]}`);
        else if (c.kind === 'std' && c.rank === 11) say(last.seat, '건너뛰기');
        else if (c.kind === 'std' && c.rank === 12) say(last.seat, activeSeats(prev).length === 2 ? '방향 전환 · 한 번 더' : '방향 전환');
        else if (c.kind === 'std' && c.rank === 13) say(last.seat, '한 번 더');
      } else if (last.kind === 'draw') {
        sound.play('deal');
        if (prev.attack > 0) say(last.seat, `+${last.count ?? 0}장`, 'rose');
      } else if (last.kind === 'penalty') {
        sound.play('illegal');
        say(last.seat, `벌칙 +${last.count ?? CALL_PENALTY}`, 'rose');
      }
      const bankrupt = next.players.findIndex((p, i) => p.out && !prev.players[i].out);
      if (bankrupt >= 0) say(bankrupt, '파산', 'rose');
    },
    [say]
  );

  /* ---------------- persistence + result ---------------- */

  useEffect(() => {
    if (!game.over) {
      onSaveSession({ kind: SESSION_KIND, state: game, aiCount } satisfies Session);
      return;
    }
    onSaveSession(null);
    if (recordedRef.current === game.id) return;
    recordedRef.current = game.id;
    const won = game.winner === 0;
    const resigned = game.endReason === '기권';
    // Walking away before playing a single card is not a loss.
    if (resigned && !humanActed(game)) return;
    const bankrupt = game.players[0].out;
    sound.play(won ? 'win' : 'lose');
    onRecordResult({
      outcome: won ? 'win' : 'loss',
      summary: won
        ? `원카드 승리 · ${game.turn}턴`
        : resigned
          ? `원카드 기권 · ${game.turn}턴`
          : bankrupt
            ? `원카드 파산 · ${game.turn}턴`
            : `원카드 패배 · ${game.turn}턴`,
      moves: game.turn,
    });
  }, [game]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- AI turns ---------------- */

  const aiTurn = !game.over && game.pendingCall === null && !game.players[game.current].human;

  useEffect(() => {
    if (!aiTurn) return;
    const seq = game.seq;
    const prevWasSame = game.last?.seat === game.current;
    const delay = game.chain ? 520 + Math.random() * 200 : (prevWasSame ? 620 : 820) + Math.random() * 380;
    // the move is searched in the background now and applied when the thinking delay ends
    const seat = game.current;
    const req = requestCardAI({ kind: 'onecard.move', state: gameRef.current, seat, level: levelRef.current });
    let alive = true;
    let timer = 0;
    const wait = new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, delay);
    });
    Promise.all([wait, req.promise])
      .then(([, result]) => {
        const g = gameRef.current;
        if (!alive || g.seq !== seq || g.over || g.pendingCall !== null) return;
        const m = result as AIMove;
        const next =
          m.type === 'play' ? playCard(g, seat, m.index, m.suit) : m.type === 'pass' || g.chain ? endChain(g, seat) : drawCards(g, seat);
        commit(g, next);
      })
      .catch(() => {
        /* a failed AI move leaves the table as it is */
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      req.cancel();
    };
  }, [aiTurn, game.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- 원카드 call windows ---------------- */

  const resolve = useCallback(
    (caller: number | null) => {
      const g = gameRef.current;
      if (g.pendingCall === null) return;
      const seat = g.pendingCall;
      const next = resolveCall(g, caller);
      setCatchWindow(null);
      commit(g, next);
      if (caller === seat) {
        sound.play('check');
        say(seat, '원카드!', 'jade');
      } else if (caller !== null) {
        say(caller, '원카드!', 'brass');
      }
    },
    [commit, say]
  );

  useEffect(() => {
    const seat = game.pendingCall;
    if (seat === null || game.over) return;
    const timers: number[] = [];
    const lv = levelRef.current;
    if (game.players[seat].human) {
      // You must declare; otherwise the first AI calls it out.
      timers.push(
        window.setTimeout(() => {
          const g = gameRef.current;
          if (g.pendingCall !== seat) return;
          const ais = activeSeats(g).filter((i) => !g.players[i].human);
          resolve(ais[0] ?? null);
        }, DECLARE_WINDOW_MS[lv] ?? 3500)
      );
    } else {
      timers.push(
        window.setTimeout(() => {
          const g = gameRef.current;
          if (g.pendingCall !== seat) return;
          if (aiDeclares(lv)) {
            resolve(seat);
            return;
          }
          // forgot — the human can catch it
          setCatchWindow({ seat, id: g.seq });
          timers.push(
            window.setTimeout(() => {
              const g2 = gameRef.current;
              if (g2.pendingCall !== seat) return;
              const others = activeSeats(g2).filter((i) => i !== seat && !g2.players[i].human);
              const catcher = others.find(() => aiCatches(lv));
              resolve(catcher ?? null);
            }, CATCH_WINDOW_MS)
          );
        }, (AI_DECLARE_DELAY_MS[lv] ?? 700) + Math.random() * 200)
      );
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [game.pendingCall, game.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- human actions ---------------- */

  const myTurn = !game.over && game.pendingCall === null && game.current === 0;
  const chainMine = canEndChain(game, 0);
  const legal = useMemo(() => new Set(myTurn ? legalPlays(game, 0) : []), [game, myTurn]);
  const callActive = !game.over && game.pendingCall !== null && (game.pendingCall === 0 || !game.players[game.pendingCall].human);
  const callMode: 'declare' | 'catch' | null = !callActive ? null : game.pendingCall === 0 ? 'declare' : 'catch';

  const onPlay = (index: number) => {
    const g = gameRef.current;
    if (!myTurn) {
      if (!g.over) sound.play('illegal');
      return;
    }
    const c = g.players[0].hand[index];
    if (!legal.has(index)) {
      sound.play('illegal');
      setShakeKey(cardKey(c));
      window.setTimeout(() => setShakeKey(null), 520);
      return;
    }
    if (c.kind === 'std' && c.rank === 7 && g.attack === 0 && g.players[0].hand.length > 1) {
      setSuitPickFor(index);
      return;
    }
    commit(g, playCard(g, 0, index));
  };

  const onPickSuit = (suit: Suit) => {
    const g = gameRef.current;
    const index = suitPickFor;
    setSuitPickFor(null);
    if (index === null || !myTurn) return;
    commit(g, playCard(g, 0, index, suit));
  };

  const onDraw = () => {
    const g = gameRef.current;
    if (!myTurn) return;
    setSuitPickFor(null);
    commit(g, g.chain ? endChain(g, 0) : drawCards(g, 0));
  };

  const onCall = () => {
    const g = gameRef.current;
    if (g.pendingCall === null) return;
    resolve(0);
  };

  const startNew = (n = aiCount) => {
    setSuitPickFor(null);
    setCatchWindow(null);
    setResultDismissed(false);
    setCopied(false);
    const next = createGame(n);
    setGameState(next);
    sound.play('deal');
  };

  const resign = () => {
    const g = gameRef.current;
    if (g.over) return;
    setGameState({ ...g, over: true, winner: null, pendingCall: null, endReason: '기권', seq: g.seq + 1, last: null });
  };

  /** The human has not acted yet — restarting or resigning costs nothing. */
  const untouched = !humanActed(game);

  const handleNewGame = () => {
    if (!game.over && !untouched) setConfirm('new');
    else startNew();
  };

  const copyLog = () => {
    const text = [`원카드 · ${levelText} · ${game.players.map((p) => p.name).join(' vs ')}`, ...game.log.map((l) => `${l.turn}. ${l.text}`), game.endReason].join('\n');
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => onToast('error', '복사하지 못했습니다')
    );
  };

  /* ---------------- derived view data ---------------- */

  const top = topCard(game);
  const me = game.players[0];
  const opponents = game.players.map((_, i) => i).filter((i) => i > 0);
  const pending = game.pendingCall;
  const currentName = game.players[game.current]?.name ?? '';

  const status: { label: string; tone: 'mine' | 'ai' | 'over' | 'idle' } = game.over
    ? { label: '게임 종료', tone: 'over' }
    : pending !== null
      ? { label: '원카드 확인', tone: pending === 0 ? 'mine' : 'ai' }
      : game.current === 0
        ? { label: '내 차례', tone: 'mine' }
        : { label: `${currentName} 차례`, tone: 'ai' };

  let prompt: { text: string; tone: 'brass' | 'rose' | 'muted' | 'jade' };
  if (game.over) prompt = { text: game.endReason, tone: game.winner === 0 ? 'jade' : 'muted' };
  else if (pending === 0) prompt = { text: "한 장 남았습니다 — '원카드!'를 외치세요", tone: 'brass' };
  else if (pending !== null)
    prompt = catchWindow?.seat === pending
      ? { text: `${game.players[pending].name}이(가) 원카드를 외치지 않았습니다 — 먼저 외치세요!`, tone: 'rose' }
      : { text: `${game.players[pending].name} 카드 한 장 남음…`, tone: 'muted' };
  else if (myTurn && game.chain)
    prompt = {
      text: `같은 숫자 이어 내기${game.attack > 0 ? ` (공격 +${game.attack})` : ''} — 더 내거나 '그만 내기'`,
      tone: game.attack > 0 ? 'rose' : 'brass',
    };
  else if (myTurn && game.attack > 0)
    prompt = legal.size
      ? { text: `공격 +${game.attack}! 더 센 공격 카드로 막거나 ${game.attack}장을 받으세요`, tone: 'rose' }
      : { text: `막을 카드가 없습니다 — ${game.attack}장을 받으세요`, tone: 'rose' };
  else if (myTurn)
    prompt = legal.size
      ? { text: '낼 카드를 고르세요 · 내지 않으려면 1장 뽑기', tone: 'brass' }
      : { text: '낼 카드가 없습니다 — 더미에서 1장 뽑으세요', tone: 'brass' };
  else prompt = { text: `${currentName}이(가) 고민 중…`, tone: 'muted' };

  const bubbleFor = (seat: number) => bubbles.filter((b) => b.seat === seat).map((b) => <BubbleTag key={b.id} b={b} mine={seat === 0} />);

  /* ---------------- table ---------------- */

  const [handRef, handW] = useWidth<HTMLDivElement>();
  const compact = handW > 0 && handW < 520;
  const cardW = compact ? 58 : 92;
  const sorted = sortHand(me.hand);
  const n = sorted.length;
  const avail = Math.max(handW - 8, cardW);
  const step = n > 1 ? Math.min(cardW * 0.74, (avail - cardW) / (n - 1)) : 0;
  const fanW = cardW + step * Math.max(0, n - 1);
  const mid = (n - 1) / 2;
  const fresh = new Set(game.last && game.last.seat === 0 ? (game.last.drawn ?? []) : []);
  const dealing = game.last?.kind === 'deal';

  // Where the top discard flies in from
  const flyFrom = (() => {
    const seat = game.last?.kind === 'play' ? game.last.seat : -1;
    if (seat <= 0) return { x: 0, y: seat === 0 ? 260 : 0 };
    const j = opponents.indexOf(seat);
    return { x: ((j + 0.5) / opponents.length - 0.5) * (compact ? 260 : 520), y: -240 };
  })();

  const discardShown = game.discard.slice(-4);
  const pileW = compact ? 'w-[68px]' : 'w-[104px]';
  const directionCW = game.direction === 1;

  const table = (
    <div className="relative flex-1 flex flex-col select-none">
      <style>{CSS}</style>

      {/* Opponents */}
      <div className={`relative z-10 flex items-start justify-around gap-1 px-2 sm:px-6 pt-4 sm:pt-6 ${opponents.length === 3 ? 'sm:justify-between' : ''}`}>
        {opponents.map((seat) => {
          const p = game.players[seat];
          const active = !game.over && game.current === seat && pending === null;
          const thinking = active && aiTurn;
          const danger = p.hand.length >= BANKRUPT_LIMIT - 4;
          return (
            <div
              key={seat}
              className={`relative flex flex-col items-center gap-2 px-2 sm:px-4 pt-2 pb-2.5 rounded-2xl transition-all duration-300 ${
                active ? 'bg-black/25 ring-1 ring-cyan-300/45 shadow-[0_0_30px_-8px_rgba(208,173,98,0.45)]' : 'bg-black/10'
              } ${p.out ? 'opacity-40 grayscale' : ''}`}
            >
              {bubbleFor(seat)}
              <BackFan count={p.hand.length} cardW={compact ? (opponents.length > 2 ? 22 : 26) : 38} />
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-6 h-6 sm:w-7 sm:h-7 shrink-0 rounded-full flex items-center justify-center text-[11px] sm:text-xs font-bold text-slate-950"
                  style={{ background: SEAT_TONE[seat] }}
                  aria-hidden
                >
                  {p.name.slice(0, 1)}
                </span>
                <div className="min-w-0 leading-tight">
                  <div className={`text-[12px] sm:text-[13px] font-semibold truncate ${active ? 'text-slate-50' : 'text-slate-300'}`}>
                    {p.name}
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-slate-400 truncate">
                    {p.out ? '파산' : thinking ? '생각 중…' : compact && opponents.length > 2 ? spec.label(level) : `${spec.label(level)} · ${p.hand.length}장`}
                  </div>
                </div>
                {!p.out && (
                  <span
                    className={`ml-0.5 tabular-nums px-1.5 py-0.5 rounded-md text-[11px] font-bold ${
                      p.hand.length === 1 ? 'bg-rose-500 text-white' : danger ? 'bg-rose-500/25 text-rose-100' : 'bg-black/35 text-slate-100'
                    }`}
                  >
                    {p.hand.length === 1 ? '1장!' : p.hand.length}
                  </span>
                )}
              </div>
              {thinking && (
                <span className="absolute -bottom-1.5 flex gap-[3px] px-2 py-1 rounded-full bg-[#141311]/90" aria-label="생각 중">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="w-1 h-1 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
                  ))}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* Centre */}
      <div className="relative flex-1 min-h-[210px] flex items-center justify-center">
        {/* direction ring */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-hidden>
          <svg viewBox="0 0 200 200" className={`oc-ring ${directionCW ? '' : 'ccw'} w-[250px] h-[250px] sm:w-[340px] sm:h-[340px] opacity-50`}>
            <circle cx="100" cy="100" r="92" fill="none" stroke="rgba(222,196,134,0.22)" strokeWidth="1" strokeDasharray="2 6" />
            {[0, 120, 240].map((a) => (
              <g key={a} transform={`rotate(${a} 100 100)`}>
                <path
                  d={directionCW ? 'M100 8 l7 0 l-4 -4 M107 8 l-4 4' : 'M100 8 l-7 0 l4 -4 M93 8 l4 4'}
                  fill="none"
                  stroke="rgba(222,196,134,0.7)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </g>
            ))}
          </svg>
        </div>

        <div className="relative flex items-center gap-5 sm:gap-10">
          {/* Draw pile */}
          <button
            type="button"
            onClick={onDraw}
            disabled={!myTurn || chainMine}
            aria-label={game.attack > 0 ? `${game.attack}장 받기` : '카드 1장 뽑기'}
            className={`group relative ${pileW} cursor-pointer disabled:cursor-default`}
          >
            {[2, 1, 0].map((k) => (
              <div
                key={k}
                className="absolute inset-0"
                style={{ transform: `translate(${k * 2}px, ${-k * 2}px)`, opacity: game.draw.length > k ? 1 : 0 }}
              >
                <PlayingCard faceDown className="w-full" />
              </div>
            ))}
            <div
              className={`relative transition-transform duration-200 ${myTurn ? 'group-hover:-translate-y-1' : ''} ${
                myTurn && legal.size === 0 ? 'rounded-[7%] ring-2 ring-cyan-300 shadow-[0_0_24px_-2px_rgba(208,173,98,0.7)]' : ''
              }`}
              style={{ opacity: game.draw.length ? 1 : 0.25 }}
            >
              <PlayingCard faceDown className="w-full" />
            </div>
            <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] text-slate-300 tabular-nums">
              더미 {game.draw.length}
            </span>
          </button>

          {/* Discard pile */}
          <div className={`relative ${pileW} aspect-[2/3]`}>
            {discardShown.map((c, i) => {
              const k = cardKey(c);
              const isTop = i === discardShown.length - 1;
              const r = (hash(k + game.discard.length) - 0.5) * 22;
              const dx = (hash(k + 'x') - 0.5) * 10;
              return (
                <div
                  key={k}
                  className={`absolute inset-0 ${isTop && game.last?.kind === 'play' ? 'oc-fly' : ''}`}
                  style={
                    {
                      transform: `translateX(${dx}px) rotate(${isTop ? r * 0.4 : r}deg)`,
                      '--fx': `${flyFrom.x}px`,
                      '--fy': `${flyFrom.y}px`,
                      '--fr': `${r * 0.4}deg`,
                      '--fr0': `${r * 2}deg`,
                      zIndex: i,
                    } as React.CSSProperties
                  }
                >
                  <PlayingCard card={c} className="w-full" recent={isTop} />
                </div>
              );
            })}

            {game.attack > 0 && (
              <div
                key={`atk-${game.attack}`}
                className="oc-pop absolute -top-4 -right-6 sm:-right-8 z-20 flex flex-col items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-b from-rose-500 to-rose-700 text-white shadow-[0_8px_24px_-6px_rgba(189,96,91,0.8)] ring-2 ring-rose-200/60"
                aria-label={`공격 누적 ${game.attack}장`}
              >
                <span className="font-display text-xl sm:text-2xl font-bold leading-none tabular-nums">+{game.attack}</span>
                <span className="text-[9px] sm:text-[10px] font-semibold tracking-wider mt-0.5">공격</span>
              </div>
            )}

            <div className="absolute -bottom-9 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1 rounded-full bg-black/45 ring-1 ring-white/10 text-[11px] sm:text-xs text-slate-200">
              {game.suit ? (
                <>
                  <SuitGlyph suit={game.suit} className="text-base leading-none" />
                  <span>{SUIT_NAME[game.suit]}</span>
                  {top.kind === 'std' && top.suit !== game.suit && <span className="text-cyan-200">· 7로 변경</span>}
                </>
              ) : (
                <span className="text-cyan-200">무늬 자유 (조커)</span>
              )}
            </div>
          </div>
        </div>

        <div className="absolute right-3 sm:right-5 bottom-2 sm:bottom-3 flex items-center gap-1.5 text-[11px] text-slate-400" aria-label="진행 방향">
          <span className="text-base leading-none text-cyan-300">{directionCW ? '↻' : '↺'}</span>
          {activeSeats(game).length === 2 ? '1:1' : directionCW ? '시계 방향' : '반시계 방향'}
        </div>
        <div className="absolute left-3 sm:left-5 bottom-2 sm:bottom-3 text-[11px] text-slate-400 tabular-nums">{game.turn}턴</div>

        {/* Suit chooser for 7 */}
        {suitPickFor !== null && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/35 backdrop-blur-[2px] animate-[fade-in_0.15s_ease-out]">
            <div className="glass-panel rounded-2xl p-4 sm:p-5 text-center oc-pop" role="dialog" aria-label="무늬 고르기">
              <div className="text-sm font-semibold text-slate-100">다음 무늬를 고르세요</div>
              <div className="text-[11px] text-slate-500 mt-0.5">7 · 무늬 바꾸기</div>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {SUITS.map((s) => {
                  const have = me.hand.filter((c, i) => i !== suitPickFor && c.kind === 'std' && c.suit === s).length;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onPickSuit(s)}
                      className="w-14 sm:w-16 py-2.5 rounded-xl bg-[#fbf7ee] hover:-translate-y-0.5 hover:shadow-[0_0_0_2px_rgba(222,196,134,0.9)] transition-all cursor-pointer"
                    >
                      <span className={`block text-2xl leading-none ${isRedSuit(s) ? 'text-[#b3262e]' : 'text-[#1f1b17]'}`}>{SUIT_SYMBOL[s]}</span>
                      <span className="block text-[10px] mt-1 text-[#5d574e] font-medium">{have}장</span>
                    </button>
                  );
                })}
              </div>
              <button type="button" onClick={() => setSuitPickFor(null)} className="mt-3 text-xs text-slate-400 hover:text-slate-200 cursor-pointer">
                취소
              </button>
            </div>
          </div>
        )}

        {game.over && resultDismissed && (
          <div className="absolute inset-x-0 top-2 z-30 flex justify-center">
            <button
              type="button"
              onClick={() => startNew()}
              className="px-5 py-2 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold shadow-lg cursor-pointer"
            >
              새 게임
            </button>
          </div>
        )}
      </div>

      {/* Prompt + my controls */}
      <div className="relative z-10 px-3 sm:px-6 pt-2">
        <div
          className={`mx-auto w-fit max-w-full text-center text-[12px] sm:text-[13px] px-3 py-1.5 rounded-full ${
            prompt.tone === 'rose'
              ? 'bg-rose-500/15 text-rose-100'
              : prompt.tone === 'brass'
                ? 'bg-cyan-400/10 text-cyan-100'
                : prompt.tone === 'jade'
                  ? 'bg-emerald-400/15 text-emerald-100'
                  : 'bg-black/20 text-slate-300'
          }`}
          aria-live="polite"
        >
          {prompt.text}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="relative flex items-center gap-2 min-w-0">
            {bubbleFor(0)}
            <span
              className={`w-7 h-7 sm:w-8 sm:h-8 shrink-0 rounded-full flex items-center justify-center text-xs font-bold text-slate-950 ${
                myTurn ? 'ring-2 ring-cyan-200 ring-offset-2 ring-offset-[#1c2c44]' : ''
              }`}
              style={{ background: SEAT_TONE[0] }}
              aria-hidden
            >
              나
            </span>
            <div className="leading-tight min-w-0">
              <div className={`text-[13px] font-semibold ${myTurn ? 'text-slate-50' : 'text-slate-300'}`}>나</div>
              <div className={`text-[11px] tabular-nums ${me.hand.length >= BANKRUPT_LIMIT - 4 ? 'text-rose-200' : 'text-slate-400'}`}>
                {me.hand.length}장 · 파산 {BANKRUPT_LIMIT}장
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDraw}
              disabled={!myTurn}
              className={`h-10 px-3.5 sm:px-4 rounded-full text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-35 disabled:pointer-events-none ${
                myTurn && chainMine
                  ? 'bg-slate-100 hover:bg-white text-slate-950'
                  : myTurn && game.attack > 0
                  ? 'bg-rose-500/90 hover:bg-rose-500 text-white'
                  : myTurn && legal.size === 0
                    ? 'bg-cyan-300 hover:bg-cyan-200 text-slate-950'
                    : 'bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 ring-1 ring-white/10'
              }`}
            >
              {myTurn && chainMine ? '그만 내기' : game.attack > 0 && myTurn ? `${game.attack}장 받기` : '카드 뽑기'}
            </button>
            <button
              type="button"
              onClick={onCall}
              disabled={!callActive}
              className={`relative overflow-hidden h-11 sm:h-12 px-4 sm:px-6 rounded-full font-display text-[15px] sm:text-base font-bold tracking-wide transition-all cursor-pointer disabled:cursor-default ${
                callMode === 'declare'
                  ? 'oc-glow bg-gradient-to-b from-cyan-200 to-cyan-500 text-slate-950 scale-105'
                  : callMode === 'catch'
                    ? 'oc-glow bg-gradient-to-b from-rose-400 to-rose-600 text-white scale-105'
                    : 'bg-black/30 text-slate-400 ring-1 ring-white/10'
              }`}
              style={{ '--glow': callMode === 'catch' ? 'rgba(189,96,91,0.6)' : 'rgba(222,196,134,0.65)' } as React.CSSProperties}
            >
              원카드!
              {callMode && (
                <span
                  key={`${game.seq}-${callMode}`}
                  className="oc-timer absolute left-0 bottom-0 h-[3px] w-full bg-black/40"
                  style={{ '--dur': `${callMode === 'declare' ? DECLARE_WINDOW_MS[level] : catchWindow ? CATCH_WINDOW_MS : (AI_DECLARE_DELAY_MS[level] ?? 700) + CATCH_WINDOW_MS}ms` } as React.CSSProperties}
                />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* My hand */}
      <div ref={handRef} className="relative mx-2 sm:mx-6 mb-3 sm:mb-5 mt-1" style={{ height: cardW * 1.4 + 26 }}>
        {sorted.map(({ card, index }, i) => {
          const k = cardKey(card);
          const playable = legal.has(index);
          const rot = (i - mid) * Math.min(3.2, 30 / Math.max(n, 1));
          const lift = Math.abs(i - mid) * Math.abs(i - mid) * (compact ? 0.35 : 0.5);
          const isFresh = fresh.has(k) || dealing;
          return (
            <div
              key={k}
              className={`absolute bottom-1 ${isFresh ? 'oc-draw' : ''}`}
              style={{
                left: Math.max(0, (handW - fanW) / 2) + i * step,
                width: cardW,
                zIndex: i,
                animationDelay: isFresh ? `${dealing ? i * 55 : (game.last?.drawn?.indexOf(k) ?? 0) * 70}ms` : undefined,
                transition: 'left 260ms cubic-bezier(.2,.9,.25,1)',
              }}
            >
              <div
                className={`transition-transform duration-200 ${shakeKey === k ? 'oc-shake' : ''}`}
                style={{ transform: `translateY(${lift - (playable ? (compact ? 10 : 16) : 0)}px) rotate(${rot}deg)`, transformOrigin: '50% 110%' }}
              >
                <div
                  className={`rounded-[7%] ${
                    playable ? 'shadow-[0_0_0_2px_rgba(222,196,134,0.95),0_0_22px_-2px_rgba(208,173,98,0.75)]' : ''
                  } ${fresh.has(k) && !dealing ? 'ring-2 ring-emerald-300/80' : ''}`}
                >
                  <PlayingCard
                    card={card}
                    className="w-full"
                    dimmed={myTurn && !playable}
                    onClick={() => onPlay(index)}
                    title={`${cardShort(card)}${playable ? ' · 낼 수 있음' : ''}`}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  /* ---------------- side panel ---------------- */

  const logRows = game.log.slice(-80).reverse();
  const logTone = (l: OCLog) =>
    l.kind === 'attack' || l.kind === 'hit' || l.kind === 'penalty' || l.kind === 'out'
      ? 'text-rose-200'
      : l.kind === 'special'
        ? 'text-cyan-200'
        : l.kind === 'call' || l.kind === 'win'
          ? 'text-emerald-200'
          : l.kind === 'info'
            ? 'text-slate-500'
            : 'text-slate-300';

  const panel = (
    <div className="flex flex-col gap-5 min-h-0 flex-1">
      <section>
        <div className="text-[11px] tracking-[0.14em] text-slate-500 mb-2">플레이어</div>
        <ul className="space-y-1.5">
          {game.players.map((p, i) => {
            const active = !game.over && game.current === i;
            const pct = Math.min(100, (p.hand.length / BANKRUPT_LIMIT) * 100);
            return (
              <li
                key={i}
                className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl ${active ? 'bg-cyan-400/10' : 'bg-white/[0.02]'} ${p.out ? 'opacity-50' : ''}`}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: SEAT_TONE[i] }} />
                <span className={`text-[13px] w-10 shrink-0 ${active ? 'text-slate-50 font-semibold' : 'text-slate-300'}`}>{p.name}</span>
                <div className="flex-1 h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${pct >= 80 ? 'bg-rose-400' : p.hand.length <= 2 ? 'bg-emerald-400' : 'bg-cyan-400/70'}`}
                    style={{ width: `${Math.max(pct, 3)}%` }}
                  />
                </div>
                <span className="text-xs tabular-nums text-slate-300 w-12 text-right">{p.out ? '파산' : `${p.hand.length}장`}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <div className="flex items-baseline justify-between mb-2">
          <span className="text-[11px] tracking-[0.14em] text-slate-500">AI 상대 수</span>
          {aiCount !== game.players.length - 1 && <span className="text-[11px] text-cyan-200">다음 판부터 적용</span>}
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/25 ring-1 ring-white/[0.05]" role="radiogroup" aria-label="AI 상대 수">
          {[1, 2, 3].map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={aiCount === k}
              onClick={() => {
                setAiCount(k);
                sound.play('click');
                if (game.over || untouched) startNew(k);
              }}
              className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                aiCount === k ? 'bg-slate-100 text-slate-950' : 'text-slate-300 hover:bg-white/[0.06]'
              }`}
            >
              {k === 1 ? '1:1' : `${k + 1}인`}
            </button>
          ))}
        </div>
      </section>

      <section className="flex-1 min-h-[160px] flex flex-col">
        <div className="text-[11px] tracking-[0.14em] text-slate-500 mb-2">진행 기록</div>
        <ol className="flex-1 overflow-y-auto max-h-[260px] lg:max-h-none -mx-1 px-1 space-y-0.5 text-[12.5px]">
          {logRows.map((l, i) => (
            <li key={`${game.log.length - i}`} className={`flex gap-2 px-2 py-1 rounded-md ${i === 0 ? 'bg-white/[0.04]' : ''}`}>
              <span className="w-6 shrink-0 text-right tabular-nums text-slate-500">{l.turn || '·'}</span>
              {l.seat >= 0 && <span className="mt-[6px] w-1.5 h-1.5 shrink-0 rounded-full" style={{ background: SEAT_TONE[l.seat] }} />}
              <span className={`min-w-0 ${logTone(l)}`}>{l.text}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );

  const actions: TableAction[] = [
    { key: 'new', label: '새 게임', icon: <IconRefresh className="w-[18px] h-[18px]" />, onClick: handleNewGame, primary: game.over },
    { key: 'resign', label: '기권', icon: <IconFlag className="w-[18px] h-[18px]" />, onClick: () => setConfirm('resign'), disabled: game.over, danger: true },
  ];

  const won = game.winner === 0;
  const winnerName = game.winner !== null ? game.players[game.winner].name : null;

  return (
    <>
      <CardTableLayout
        gameId={gameId}
        status={status}
        level={{ value: level, onChange: onChangeLevel }}
        felt="navy"
        onExit={onExit}
        table={table}
        panel={panel}
        actions={actions}
        rules={<Rules />}
      />

      <ResultDialog
        open={game.over && !resultDismissed}
        outcome={won ? 'win' : 'loss'}
        title={won ? '승리!' : game.endReason === '기권' ? '기권' : me.out ? '파산' : `${winnerName ?? '상대'} 승리`}
        reason={
          game.endReason === '기권'
            ? untouched
              ? '아직 한 장도 내지 않아 전적에는 기록되지 않습니다.'
              : '이번 판은 패배로 기록됩니다.'
            : game.endReason
        }
        emblem={
          <div className="w-12 mx-auto rotate-[-8deg]">
            <PlayingCard card={{ kind: 'joker', color: won ? 'red' : 'black' }} className="w-full" />
          </div>
        }
        facts={[
          { label: '총 턴', value: `${game.turn}` },
          { label: '남은 카드', value: me.out ? '파산' : `${me.hand.length}장` },
          { label: '레벨', value: spec.label(level) },
        ]}
        copied={copied}
        onRematch={() => startNew()}
        onCopy={copyLog}
        onReview={() => setResultDismissed(true)}
        onExit={onExit}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'resign' ? '기권할까요?' : '새 게임을 시작할까요?'}
        body={
          untouched
            ? '아직 한 장도 내지 않았으므로 전적에 기록되지 않고 새 판을 시작합니다.'
            : confirm === 'resign'
              ? '진행 중인 판은 패배로 기록됩니다.'
              : '진행 중인 판은 기권 처리되어 패배로 기록됩니다.'
        }
        confirmLabel={confirm === 'resign' ? '기권' : '새 게임'}
        tone="danger"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const kind = confirm;
          setConfirm(null);
          if (kind === 'resign' && !humanActed(gameRef.current)) {
            // Nothing played yet: no result to show or record — just deal again.
            startNew();
            onToast('info', '아직 한 장도 내지 않아 기록 없이 새 판을 시작했습니다');
          } else if (kind === 'resign') {
            resign();
          } else {
            // record the forfeit, then deal a new game
            const g = gameRef.current;
            if (!g.over && recordedRef.current !== g.id && humanActed(g)) {
              recordedRef.current = g.id;
              onRecordResult({ outcome: 'loss', summary: `원카드 기권 · ${g.turn}턴`, moves: g.turn });
            }
            startNew();
          }
        }}
      />
    </>
  );
};

/* ------------------------------------------------------------------ */
/* Rules                                                                */
/* ------------------------------------------------------------------ */

const Rules: React.FC = () => (
  <>
    <p>
      조커 2장을 포함한 <b className="text-slate-100">54장</b>으로 합니다. 각자 <b className="text-slate-100">7장</b>씩 받고, 한 장을 펼쳐
      시작합니다(첫 카드의 효과는 없으며 조커가 나오면 다시 뽑습니다). 선은 무작위입니다. 손패를 먼저 모두 내는 사람이 이깁니다.
    </p>
    <h3 className="font-semibold text-slate-100 pt-1">카드 내기</h3>
    <ul className="list-disc pl-5 space-y-1">
      <li>맨 위 카드와 <b className="text-slate-100">무늬가 같거나 숫자가 같은</b> 카드를 한 장 냅니다.</li>
      <li>조커는 언제든 낼 수 있고, 조커 다음에는 아무 카드나 낼 수 있습니다.</li>
      <li>낼 카드가 없거나 내고 싶지 않으면 더미에서 1장을 뽑고 차례를 넘깁니다.</li>
      <li>
        <b className="text-slate-100">같은 숫자 연속 내기</b> — 카드를 낸 뒤 같은 숫자 카드가 더 있으면 그 차례에 이어서 낼 수 있습니다(마지막 카드의
        무늬가 다음 무늬). 그만 내려면 <b className="text-slate-100">'그만 내기'</b>를 누릅니다. 효과는 합쳐집니다: 공격은 누적, J는 한 장마다 한 명씩
        더 건너뛰고, Q는 장마다 방향이 바뀌며, K는 한 번 더 한 번만, 7은 마지막에 고른 무늬가 적용됩니다. 조커는 연속으로 낼 수 없습니다.
      </li>
    </ul>
    <h3 className="font-semibold text-slate-100 pt-1">공격 카드</h3>
    <ul className="list-disc pl-5 space-y-1">
      <li>
        2 <b className="text-rose-200">+2</b> · A <b className="text-rose-200">+3</b> · ♠A <b className="text-rose-200">+5</b> · 흑백 조커{' '}
        <b className="text-rose-200">+5</b> · 컬러 조커 <b className="text-rose-200">+7</b>
      </li>
      <li>
        공격은 누적됩니다. 공격을 받으면 <b className="text-slate-100">맨 위 카드와 같거나 더 센</b> 공격 카드(무늬나 숫자가 맞아야 함, 조커는
        언제나 가능)로 막아 다음 사람에게 넘기거나, 누적된 장수를 모두 받습니다.
      </li>
      <li>예) ♥2 공격에는 다른 2, ♥A, 조커로 막을 수 있습니다. A 공격은 2로 막을 수 없습니다. 컬러 조커는 막을 수 없습니다.</li>
    </ul>
    <h3 className="font-semibold text-slate-100 pt-1">특수 카드 (공격을 받지 않을 때)</h3>
    <ul className="list-disc pl-5 space-y-1">
      <li>J — 다음 사람을 건너뜁니다.</li>
      <li>Q — 진행 방향을 바꿉니다. 1:1(두 명 남았을 때)에서는 J처럼 한 번 더 내 차례가 됩니다.</li>
      <li>K — 한 번 더 냅니다(낼 카드가 없으면 1장 뽑기).</li>
      <li>7 — 다음 무늬를 정합니다. 다음 사람은 그 무늬, 또는 다른 7이나 조커를 내야 합니다.</li>
    </ul>
    <h3 className="font-semibold text-slate-100 pt-1">원카드 · 파산</h3>
    <ul className="list-disc pl-5 space-y-1">
      <li>
        카드를 내서 한 장이 남으면 <b className="text-cyan-200">'원카드!'</b> 버튼을 눌러 외쳐야 합니다. 제한 시간 안에 외치지 못하면 상대가 먼저
        외치고, 벌칙으로 <b className="text-slate-100">{CALL_PENALTY}장</b>을 받습니다.
      </li>
      <li>AI가 한 장 남기고 외치지 않으면(버튼이 붉게 빛남) 먼저 '원카드!'를 눌러 벌칙을 줄 수 있습니다.</li>
      <li>
        손패가 <b className="text-slate-100">{BANKRUPT_LIMIT}장 이상</b>이 되면 파산합니다. 내가 파산하면 패배, AI가 파산하면 그 AI는 빠지고 남은
        사람끼리 계속합니다.
      </li>
      <li>더미가 떨어지면 버린 카드(맨 위 제외)를 섞어 새 더미로 씁니다. 600턴이 지나면 손패가 가장 적은 사람이 이깁니다.</li>
    </ul>
    <p className="text-slate-400 text-[13px] pt-1">진행 중인 판은 매 턴 자동 저장되어, 나갔다 와도 이어서 할 수 있습니다.</p>
  </>
);

export default OnecardGame;
