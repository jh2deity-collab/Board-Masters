import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CardGameProps } from '../shared/types';
import { CardTableLayout, ChipStack, type TableAction } from '../shared/CardTableLayout';
import { ConfirmDialog, ResultDialog } from '../../components/game/MatchUI';
import { IconFlag, IconRefresh } from '../../components/Icons';
import { CARD_LEVELS } from '../../engines/ladders';
import { sound } from '../../utils/sound';
import type { Card } from './cards';
import { handDetail, score } from './evaluator';
import {
  applyAction,
  blindLevelIndex,
  BLIND_LEVELS,
  clampRaise,
  concludeHand,
  HANDS_PER_LEVEL,
  legalActions,
  newMatch,
  nextHand,
  potSize,
  restoreMatch,
  toSaved,
  type ActionRecord,
  type HandState,
  type MatchState,
  type PlayerAction,
  type Seat,
} from './engine';
import { drawText, estimateEquity } from './ai';
import { requestCardAI } from '../../utils/cardAiClient';
import { className as startingName, preflopPercentile } from './preflop';
import { BetChips, CardSlot, ChipEmblem, HandRecapCard, HoldemStyles, SeatPlate, TableCard, Toggle, fmt } from './TableParts';

const ODDS_KEY = 'bm.holdem.oddsHelper';
const readOddsPref = () => {
  try {
    return localStorage.getItem(ODDS_KEY) === '1';
  } catch {
    return false;
  }
};

const STREET_NAME: Record<HandState['street'], string> = {
  preflop: '프리플롭',
  flop: '플롭',
  turn: '턴',
  river: '리버',
  showdown: '쇼다운',
};

const BOARD_SIZE = 'w-[52px] min-[400px]:w-[56px] sm:w-[72px] xl:w-[80px]';
const MY_CARD = 'w-[54px] min-[400px]:w-[60px] sm:w-[82px] xl:w-[88px]';
const AI_CARD = 'w-[40px] sm:w-[60px] xl:w-[66px]';

/** Last action of a seat in this hand (shown as the seat badge). */
function lastAction(h: HandState, seat: Seat): ActionRecord | null {
  for (let i = h.actions.length - 1; i >= 0; i--) {
    const a = h.actions[i];
    if (a.seat !== seat) continue;
    // Blind posts only matter until the seat acts; after the street changes the badge clears.
    if (a.street !== h.street && !h.result) return null;
    return a;
  }
  return null;
}

const HoldemGame: React.FC<CardGameProps> = ({
  gameId,
  level,
  onChangeLevel,
  savedSession,
  onSaveSession,
  onRecordResult,
  onToast,
  onExit,
}) => {
  // Resumed sessions get a freshly shuffled remainder of the deck (the save never contains it).
  const [restored] = useState<MatchState | null>(() => restoreMatch(savedSession));
  const [match, setMatch] = useState<MatchState>(() => restored ?? newMatch());
  const [shown, setShown] = useState(() => (restored ? restored.hand.board.length : 0));
  const [thinking, setThinking] = useState(false);
  const [raiseTo, setRaiseTo] = useState(0);
  const [resultOpen, setResultOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | 'new' | 'resign'>(null);
  const [copied, setCopied] = useState(false);
  const [resigned, setResigned] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [oddsOn, setOddsOn] = useState(readOddsPref);
  const toggleOdds = (v: boolean) => {
    setOddsOn(v);
    try {
      localStorage.setItem(ODDS_KEY, v ? '1' : '0');
    } catch {
      /* private mode: the toggle just isn't remembered */
    }
  };

  const h = match.hand;
  const spec = CARD_LEVELS.holdem!;
  const levelRef = useRef(level);
  levelRef.current = level;

  const toasted = useRef(false);
  useEffect(() => {
    if (toasted.current) return;
    toasted.current = true;
    if (restored) onToast('info', `저장된 매치를 이어서 진행합니다 · 핸드 #${restored.hand.no}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------- persistence ---------------- */
  useEffect(() => {
    onSaveSession(match.winner !== null ? null : toSaved(match));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match]);

  /* ---------------- board reveal pacing ---------------- */
  const fullyShown = shown >= h.board.length;
  useEffect(() => {
    if (shown > h.board.length) {
      setShown(h.board.length);
      return;
    }
    if (fullyShown) return;
    const first = shown === 0 || shown === 3 || shown === 4;
    const t = window.setTimeout(
      () => {
        setShown((s) => s + 1);
        sound.play('deal');
      },
      first ? (h.result ? 750 : 420) : 170,
    );
    return () => window.clearTimeout(t);
  }, [shown, h.board.length, fullyShown, h.result]);

  const handOver = !!h.result && fullyShown;
  const showdown = h.result?.reason === 'showdown';

  // AI hole cards flip as soon as the hand is going to showdown (all-in) or at the river showdown.
  useEffect(() => {
    if (showdown && !flipped) {
      const t = window.setTimeout(() => setFlipped(true), 250);
      return () => window.clearTimeout(t);
    }
    if (!showdown && flipped) setFlipped(false);
  }, [showdown, flipped]);

  /* ---------------- hand end ---------------- */
  const concludedNo = match.history.length ? match.history[match.history.length - 1].no : 0;
  useEffect(() => {
    if (!handOver || concludedNo === h.no) return;
    const t = window.setTimeout(() => {
      const r = h.result!;
      if (r.winners.length === 1) sound.play(r.winners[0] === 0 ? 'win' : 'lose');
      else sound.play('chip');
      setMatch((m) => concludeHand(m));
    }, 380);
    return () => window.clearTimeout(t);
  }, [handOver, concludedNo, h.no, h.result]);

  /* ---------------- match end ---------------- */
  useEffect(() => {
    if (match.winner === null || match.recorded) return;
    const n = match.hand.no;
    const win = match.winner === 0;
    onRecordResult({
      outcome: win ? 'win' : 'loss',
      summary: win ? `${n}핸드 만에 승리` : resigned ? `${n}핸드 · 기권` : `${n}핸드 만에 패배`,
      moves: n,
    });
    setMatch((m) => ({ ...m, recorded: true }));
    // Not cleared on the recorded-flag update below (that re-runs this effect).
    window.setTimeout(() => setResultOpen(true), resigned ? 0 : 1100);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.winner, match.recorded]);

  /* ---------------- AI turn ---------------- */
  const aiTurn = !h.result && h.toAct === 1 && fullyShown && match.winner === null;
  useEffect(() => {
    if (!aiTurn) return;
    setThinking(true);
    const legal = legalActions(h)!;
    const big = legal.callAmount > h.bb * 4 || h.street === 'river';
    const delay = 520 + Math.random() * 650 + (big ? 450 : 0);
    // the decision is computed in the background now and applied when the thinking delay ends
    const req = requestCardAI({ kind: 'holdem.decide', hand: h, level: levelRef.current, opts: { profile: match.profile[0] } });
    let alive = true;
    let timer = 0;
    const wait = new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, delay);
    });
    Promise.all([wait, req.promise])
      .then(([, a]) => {
        if (!alive) return;
        setThinking(false);
        act(a as PlayerAction);
      })
      .catch(() => {
        if (alive) setThinking(false);
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      req.cancel();
      setThinking(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiTurn, h]);

  const act = useCallback((a: PlayerAction) => {
    setMatch((m) => {
      const hand = m.hand;
      const legal = legalActions(hand);
      if (!legal) return m;
      let next: HandState;
      try {
        next = applyAction(hand, a);
      } catch {
        sound.play('illegal');
        return m;
      }
      sound.play(a.type === 'raise' || a.type === 'call' ? 'chip' : a.type === 'fold' ? 'place' : 'click');
      return { ...m, hand: next };
    });
  }, []);

  /* ---------------- player controls ---------------- */
  const myTurn = !h.result && h.toAct === 0 && fullyShown && match.winner === null;
  const legal = myTurn ? legalActions(h) : null;
  const pot = potSize(h);
  const toCall = legal?.callAmount ?? 0;

  // Reset the slider to a sensible default whenever it becomes my turn.
  useEffect(() => {
    if (!legal || !legal.canRaise) return;
    const def = legal.isBet ? Math.max(legal.minTo, Math.round((pot * 0.5) / 5) * 5) : legal.minTo;
    setRaiseTo(clampRaise(h, def));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurn, h.actions.length]);

  const quick = (frac: number | 'allin') => {
    if (!legal || !legal.canRaise) return;
    if (frac === 'allin') return setRaiseTo(legal.maxTo);
    const to = legal.isBet ? pot * frac : h.bet + (pot + toCall) * frac;
    setRaiseTo(clampRaise(h, Math.round(to / 5) * 5));
    sound.play('click');
  };

  const doFold = () => legal?.canFold && act({ type: 'fold' });
  const doCheckCall = () => legal && act(legal.canCheck ? { type: 'check' } : { type: 'call' });
  const doRaise = () => legal?.canRaise && act({ type: 'raise', to: clampRaise(h, raiseTo) });

  const startNext = () => {
    if (!handOver || match.winner !== null) return;
    setShown(0);
    setFlipped(false);
    setMatch((m) => nextHand(m));
    sound.play('deal');
  };

  const restart = () => {
    setMatch(newMatch());
    setShown(0);
    setFlipped(false);
    setResigned(false);
    setResultOpen(false);
    setCopied(false);
    sound.play('deal');
  };

  const resign = () => {
    setConfirm(null);
    setResigned(true);
    setMatch((m) => ({ ...concludeHand(m), winner: 1 }));
  };

  // Keyboard: F fold · C check/call · R bet/raise · Enter next hand
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || confirm || resultOpen) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' && (e.key === 'Enter' || e.key === ' ')) return;
      const k = e.key.toLowerCase();
      if (myTurn && k === 'f') doFold();
      else if (myTurn && k === 'c') doCheckCall();
      else if (myTurn && k === 'r') doRaise();
      else if (k === 'enter' && handOver && match.winner === null && tag !== 'BUTTON') startNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------------- derived view ---------------- */
  const board = h.board.slice(0, shown);
  // the cards revealed on the current street are the most recent ones on the board
  const newestFrom = h.street === 'flop' ? 0 : h.street === 'turn' ? 3 : h.street === 'river' ? 4 : -1;
  const me = h.seats[0];
  const ai = h.seats[1];
  const r = h.result;
  const winners = handOver && r ? r.winners : [];
  const highlight = useMemo(() => {
    const s = new Set<Card>();
    if (!handOver || !r?.hands) return s;
    for (const w of r.winners) for (const c of r.hands[w].five) s.add(c);
    return s;
  }, [handOver, r]);
  const showHighlight = handOver && showdown;
  const aiFaceUp = showdown && flipped;

  const myReadout = useMemo(() => {
    if (board.length === 0) {
      const p = preflopPercentile(me.hole[0], me.hole[1]);
      return { main: `스타팅 핸드 ${startingName(me.hole[0], me.hole[1])}`, sub: `전체 핸드 중 상위 ${Math.max(1, Math.round(p * 100))}%` };
    }
    const s = score([...me.hole, ...board]);
    return { main: `현재: ${handDetail(s)}`, sub: drawText(me.hole, board) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.no, shown, me.hole]);

  // Odds helper: my equity against a random hand (never looks at the AI's cards) and the pot odds of a call.
  const myEquity = useMemo(() => {
    if (!oddsOn || me.folded) return null;
    const t0 = performance.now();
    return estimateEquity(me.hole, board, null, 2500, Math.random, t0 + 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oddsOn, h.no, shown, me.folded]);
  const needEq = legal && legal.callAmount > 0 ? legal.callAmount / (pot + legal.callAmount) : null;

  const blindIdx = blindLevelIndex(h.no);
  const nextBlinds = BLIND_LEVELS[blindIdx + 1];
  const handsToRaise = HANDS_PER_LEVEL - ((h.no - 1) % HANDS_PER_LEVEL);

  const status: { label: string; tone: 'mine' | 'ai' | 'over' | 'idle' } =
    match.winner !== null
      ? { label: match.winner === 0 ? '매치 승리' : '매치 종료', tone: 'over' }
      : myTurn
        ? { label: '내 차례', tone: 'mine' }
        : aiTurn || thinking
          ? { label: 'AI 생각 중', tone: 'ai' }
          : handOver
            ? { label: '핸드 종료', tone: 'idle' }
            : { label: '딜링', tone: 'idle' };

  // Pot in the middle excludes chips still in front of the seats.
  const centrePot = r ? r.pot : pot - me.street - ai.street;
  const potTarget = handOver && r && concludedNo === h.no ? (r.winners.length === 2 ? 'split' : r.winners[0] === 0 ? 'me' : 'ai') : null;

  const banner = (() => {
    if (!handOver || !r) return null;
    const net = r.net[0];
    if (r.winners.length === 2) return { title: '스플릿 팟', sub: `${r.hands![0].detail} · 팟을 나눕니다`, tone: 'split' as const };
    const meWon = r.winners[0] === 0;
    const how =
      r.reason === 'fold'
        ? meWon
          ? 'AI가 폴드했습니다'
          : '폴드했습니다'
        : r.hands![r.winners[0]].detail + (r.hands![0].detail === r.hands![1].detail ? ' · 키커 차이' : '');
    return {
      title: meWon ? `승리 +${fmt(net)}` : `AI 승리 ${fmt(net)}`,
      sub: how + (r.refund && r.refund.amount > 0 ? ` · 콜되지 않은 ${fmt(r.refund.amount)} 반환` : ''),
      tone: meWon ? ('win' as const) : ('loss' as const),
    };
  })();

  /* ---------------- table ---------------- */
  const sliderPct = legal?.canRaise && legal.maxTo > legal.minTo ? ((raiseTo - legal.minTo) / (legal.maxTo - legal.minTo)) * 100 : 100;
  const raiseIsAllIn = !!legal?.canRaise && raiseTo >= legal.maxTo;

  const table = (
    <div className="relative flex-1 min-h-0 flex flex-col items-center justify-between px-2.5 sm:px-6 pt-2.5 sm:pt-5 pb-2 sm:pb-4 select-none">
      <HoldemStyles />
      {/* table rail line */}
      <div className="pointer-events-none absolute inset-x-[6%] top-[20%] bottom-[30%] rounded-[50%] border border-white/[0.06]" aria-hidden />

      {/* AI seat */}
      <div className="relative z-10 flex flex-row items-center gap-2 sm:gap-4">
        <SeatPlate
          who="ai"
          name="AI"
          sub={`${spec.label(level)} ${spec.tier(level)}`}
          stack={ai.stack}
          active={aiTurn}
          thinking={thinking}
          button={h.button === 1}
          action={lastAction(h, 1)}
          reveal={aiFaceUp && r?.hands ? r.hands[1].detail : null}
          allIn={!r && ai.stack === 0}
          winner={winners.includes(1) && winners.length === 1}
        />
        <div className="flex gap-1.5 order-first sm:order-none" key={`ai-${h.no}`}>
          {ai.hole.map((c, i) => (
            <TableCard
              key={`${h.no}-${i}-${aiFaceUp ? 'up' : 'down'}`}
              card={c}
              faceDown={!aiFaceUp}
              size={AI_CARD}
              anim={aiFaceUp ? 'flip' : 'deal'}
              delay={aiFaceUp ? i * 90 : i * 180}
              highlight={showHighlight && highlight.has(c)}
              dim={(showHighlight && !highlight.has(c)) || (ai.folded && !aiFaceUp)}
            />
          ))}
        </div>
      </div>

      <BetChips amount={ai.street} from="top" />

      {/* Centre: street, board, pot */}
      <div className="relative z-10 flex flex-col items-center gap-1.5 sm:gap-3 w-full">
        <div className="flex items-center gap-2 text-[11px] tracking-[0.18em] text-slate-300/90">
          <span className="w-6 h-px bg-white/20" />
          <span>{h.result && !fullyShown ? '올인 · 보드 공개' : STREET_NAME[h.result ? (showdown ? 'showdown' : h.street) : h.street]}</span>
          <span className="text-slate-400 tracking-normal">· 핸드 #{h.no}</span>
          <span className="w-6 h-px bg-white/20" />
        </div>
        <div className="flex gap-1.5 sm:gap-2">
          {[0, 1, 2, 3, 4].map((i) =>
            i < board.length ? (
              <TableCard
                key={`${h.no}-b${i}`}
                card={board[i]}
                size={BOARD_SIZE}
                anim="deal"
                recent={newestFrom >= 0 && i >= newestFrom && !showdown}
                highlight={showHighlight && highlight.has(board[i])}
                dim={showHighlight && !highlight.has(board[i])}
              />
            ) : (
              <CardSlot key={`s${i}`} size={BOARD_SIZE} />
            ),
          )}
        </div>
        <div className="relative h-[44px] sm:h-[62px] w-full flex items-center justify-center">
          {centrePot > 0 && (
            <div
              className="transition-all duration-700 ease-[cubic-bezier(0.5,0,0.2,1)]"
              style={{
                transform:
                  potTarget === 'me' ? 'translateY(170px) scale(0.8)' : potTarget === 'ai' ? 'translateY(-200px) scale(0.8)' : 'none',
                opacity: potTarget ? 0 : 1,
              }}
            >
              <ChipStack amount={centrePot} label={`팟 ${fmt(centrePot)}`} className="flex-row! gap-2!" />
            </div>
          )}
          {banner && (
            <div
              className={`hd-pop absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 px-5 py-2 rounded-2xl border backdrop-blur-md text-center shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] min-w-[220px] max-w-[92%] ${
                banner.tone === 'win'
                  ? 'bg-[#1d1b18]/90 border-cyan-300/50'
                  : banner.tone === 'loss'
                    ? 'bg-[#1d1b18]/90 border-rose-300/35'
                    : 'bg-[#1d1b18]/90 border-white/15'
              }`}
            >
              <div className={`font-display text-lg font-bold tabular-nums ${banner.tone === 'win' ? 'text-cyan-200' : banner.tone === 'loss' ? 'text-rose-200' : 'text-slate-100'}`}>
                {banner.title}
              </div>
              <div className="text-xs text-slate-300">{banner.sub}</div>
            </div>
          )}
        </div>
      </div>

      <BetChips amount={me.street} from="bottom" />

      {/* Player seat */}
      <div className="relative z-10 flex flex-row items-center gap-2 sm:gap-4">
        <div className="flex gap-2 sm:order-last" key={`me-${h.no}`}>
          {me.hole.map((c, i) => (
            <TableCard
              key={`${h.no}-m${i}`}
              card={c}
              size={MY_CARD}
              anim="deal"
              delay={90 + i * 180}
              highlight={showHighlight && highlight.has(c)}
              dim={(showHighlight && !highlight.has(c)) || me.folded}
            />
          ))}
        </div>
        <SeatPlate
          who="me"
          name="나"
          sub={board.length ? myReadout.main.replace('현재: ', '') : startingName(me.hole[0], me.hole[1])}
          stack={me.stack}
          active={myTurn}
          button={h.button === 0}
          action={lastAction(h, 0)}
          reveal={showdown && fullyShown && r?.hands ? r.hands[0].detail : null}
          allIn={!r && me.stack === 0}
          winner={winners.includes(0) && winners.length === 1}
        />
      </div>


      {/* Action bar */}
      <div className="relative z-10 w-full max-w-[640px] mt-3 min-h-[104px] flex items-center justify-center">
        {match.winner !== null ? (
          <div className="flex flex-col items-center gap-2">
            <span className="text-sm text-slate-200">{match.winner === 0 ? 'AI의 칩을 모두 따냈습니다.' : resigned ? '이번 매치를 기권했습니다.' : '칩을 모두 잃었습니다.'}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setResultOpen(true)} className="px-4 py-2 rounded-full border border-white/15 text-sm text-slate-200 hover:bg-white/[0.06] cursor-pointer">
                결과 보기
              </button>
              <button type="button" onClick={restart} className="px-5 py-2 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer">
                새 매치
              </button>
            </div>
          </div>
        ) : handOver ? (
          <button
            type="button"
            onClick={startNext}
            disabled={concludedNo !== h.no}
            className="hd-pop px-8 py-3 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold shadow-[0_10px_30px_-10px_rgba(0,0,0,0.8)] cursor-pointer disabled:opacity-60"
          >
            다음 핸드 <span className="ml-1.5 text-[11px] font-medium text-slate-600">Enter</span>
          </button>
        ) : legal ? (
          <div className="hd-pop w-full rounded-2xl bg-black/35 border border-white/10 backdrop-blur-md p-2.5 sm:p-3 space-y-2.5">
            {oddsOn && myEquity !== null && (
              <div className="flex items-center justify-center gap-3 text-[11px] tabular-nums lg:hidden">
                <span className="text-slate-400">
                  승률 <b className="font-semibold text-slate-100">{Math.round(myEquity * 100)}%</b>
                </span>
                {needEq !== null && (
                  <span className="text-slate-400">
                    콜 필요 <b className={`font-semibold ${myEquity >= needEq ? 'text-emerald-200' : 'text-rose-200'}`}>{Math.round(needEq * 100)}%</b>
                  </span>
                )}
              </div>
            )}
            {legal.canRaise && (
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="flex gap-1 shrink-0">
                  {(
                    [
                      ['½팟', 0.5],
                      ['⅔팟', 2 / 3],
                      ['팟', 1],
                      ['올인', 'allin'],
                    ] as const
                  ).map(([lab, f]) => (
                    <button
                      key={lab}
                      type="button"
                      onClick={() => quick(f)}
                      className="px-2 sm:px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 cursor-pointer"
                    >
                      {lab}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  aria-label="베팅 금액"
                  className="hd-range flex-1 min-w-0"
                  min={legal.minTo}
                  max={legal.maxTo}
                  step={Math.max(1, Math.min(h.sb, legal.maxTo - legal.minTo || 1))}
                  value={raiseTo}
                  onChange={(e) => setRaiseTo(Number(e.target.value))}
                  disabled={legal.maxTo === legal.minTo}
                  style={{ ['--hd-fill' as string]: `${sliderPct}%` }}
                />
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={doFold}
                disabled={!legal.canFold}
                className="py-2.5 sm:py-3 rounded-xl text-sm font-semibold bg-rose-500/15 text-rose-100 border border-rose-300/25 hover:bg-rose-500/25 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
              >
                폴드
              </button>
              <button
                type="button"
                onClick={doCheckCall}
                className="py-2.5 sm:py-3 rounded-xl text-sm font-semibold bg-white/[0.08] text-slate-50 border border-white/15 hover:bg-white/[0.14] cursor-pointer tabular-nums"
              >
                {legal.canCheck ? '체크' : legal.callAmount < h.bet - me.street ? `올인 콜 ${fmt(legal.callAmount)}` : `콜 ${fmt(legal.callAmount)}`}
              </button>
              <button
                type="button"
                onClick={doRaise}
                disabled={!legal.canRaise}
                className="py-2.5 sm:py-3 rounded-xl text-sm font-bold bg-gradient-to-b from-cyan-300 to-cyan-500 text-slate-950 hover:from-cyan-200 hover:to-cyan-400 disabled:opacity-30 disabled:pointer-events-none cursor-pointer tabular-nums shadow-[0_6px_18px_-8px_rgba(208,173,98,0.8)]"
              >
                {!legal.canRaise ? (legal.isBet ? '벳' : '레이즈') : raiseIsAllIn ? `올인 ${fmt(raiseTo)}` : `${legal.isBet ? '벳' : '레이즈'} ${fmt(raiseTo)}`}
              </button>
            </div>
          </div>
        ) : (
          <span className="text-sm text-slate-300">
            {thinking || aiTurn ? 'AI가 생각하고 있습니다…' : h.result ? '보드를 공개합니다…' : '카드를 나눠 주는 중…'}
          </span>
        )}
      </div>
    </div>
  );

  /* ---------------- side panel ---------------- */
  const total = me.stack + ai.stack + (r ? 0 : pot);
  const myShare = total ? ((me.stack + (r ? 0 : me.total)) / total) * 100 : 50;
  const recent = match.history.slice(-10).reverse();
  const tail = match.history[match.history.length - 1];
  const lastEntry = tail?.recap ? { ...tail, recap: tail.recap } : null;

  const panel = (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-2xl bg-black/20 border border-white/[0.06] px-3.5 py-3">
          <div className="text-[11px] text-slate-500">블라인드 · 레벨 {blindIdx + 1}</div>
          <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-0.5">
            {fmt(h.sb)} / {fmt(h.bb)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
            {nextBlinds ? `${handsToRaise}핸드 후 ${fmt(nextBlinds[0])}/${fmt(nextBlinds[1])}` : '최고 레벨'}
          </div>
        </div>
        <div className="rounded-2xl bg-black/20 border border-white/[0.06] px-3.5 py-3">
          <div className="text-[11px] text-slate-500">핸드</div>
          <div className="font-display text-lg font-semibold text-slate-100 tabular-nums mt-0.5">#{h.no}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">{h.button === 0 ? '내가 딜러 버튼' : 'AI가 딜러 버튼'}</div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5 tabular-nums">
          <span>나 {fmt(me.stack + (r ? 0 : me.total))}</span>
          <span>AI {fmt(ai.stack + (r ? 0 : ai.total))}</span>
        </div>
        <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
          <div className="h-full bg-gradient-to-r from-cyan-500 to-cyan-300 transition-all duration-700" style={{ width: `${myShare}%` }} />
        </div>
      </div>

      <div className="rounded-2xl bg-cyan-400/[0.06] border border-cyan-300/15 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">내 패</span>
          <Toggle on={oddsOn} onChange={toggleOdds} label="승률 도우미" />
        </div>
        <div className="text-[15px] font-semibold text-cyan-100 mt-0.5">{myReadout.main}</div>
        {myReadout.sub && <div className="text-xs text-slate-300 mt-0.5">{myReadout.sub}</div>}
        {oddsOn && myEquity !== null && (
          <div className="mt-2.5 pt-2.5 border-t border-white/[0.07]">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-slate-400">무작위 핸드 상대 승률</span>
              <span className="font-semibold text-slate-100 tabular-nums">{Math.round(myEquity * 100)}%</span>
            </div>
            <div className="relative h-1.5 mt-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div className="h-full bg-gradient-to-r from-cyan-500 to-cyan-300 transition-all duration-500" style={{ width: `${myEquity * 100}%` }} />
              {needEq !== null && <div className="absolute top-0 bottom-0 w-0.5 bg-rose-200" style={{ left: `${needEq * 100}%` }} title="콜에 필요한 승률" />}
            </div>
            {needEq !== null && (
              <div className="text-[11px] text-slate-400 mt-1.5 tabular-nums">
                콜하려면 승률 {Math.round(needEq * 100)}% 이상 필요 (팟 오즈 {fmt(legal!.callAmount)} : {fmt(pot)})
              </div>
            )}
            <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">AI의 실제 패는 보지 않고, 남은 카드만으로 계산합니다.</p>
          </div>
        )}
      </div>

      {lastEntry && <HandRecapCard entry={lastEntry} />}

      <div>
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-xs font-semibold text-slate-300">핸드 기록</h3>
          <span className="text-[11px] text-slate-500">최근 10핸드</span>
        </div>
        {recent.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">아직 끝난 핸드가 없습니다.</p>
        ) : (
          <ul className="space-y-1">
            {recent.map((e) => (
              <li key={e.no} className="flex items-center gap-2.5 text-xs py-1.5 px-2 rounded-lg odd:bg-white/[0.025]">
                <span className="w-8 text-slate-500 tabular-nums">#{e.no}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                    e.winner === 0 ? 'bg-cyan-400/15 text-cyan-200' : e.winner === 1 ? 'bg-rose-400/10 text-rose-200' : 'bg-white/[0.06] text-slate-300'
                  }`}
                >
                  {e.winner === 0 ? '나' : e.winner === 1 ? 'AI' : '분할'}
                </span>
                <span className="flex-1 text-slate-300 truncate">{e.how}</span>
                <span className={`tabular-nums font-semibold ${e.net > 0 ? 'text-cyan-200' : e.net < 0 ? 'text-rose-200' : 'text-slate-400'}`}>
                  {e.net > 0 ? '+' : ''}
                  {fmt(e.net)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-[11px] text-slate-500 leading-relaxed hidden lg:block">단축키 F 폴드 · C 체크/콜 · R 벳/레이즈 · Enter 다음 핸드</p>
    </div>
  );

  const inProgress = match.winner === null && match.history.length > 0;
  const actions: TableAction[] = [
    {
      key: 'new',
      label: '새 매치',
      icon: <IconRefresh className="w-[18px] h-[18px]" />,
      onClick: () => (inProgress ? setConfirm('new') : restart()),
    },
    {
      key: 'resign',
      label: '기권',
      icon: <IconFlag className="w-[18px] h-[18px]" />,
      onClick: () => setConfirm('resign'),
      disabled: match.winner !== null,
      danger: true,
    },
  ];

  const rules = (
    <>
      <p>
        <b className="text-slate-100">헤즈업 노리밋 텍사스 홀덤</b> — AI와 1대1로 칩을 겨룹니다. 두 사람 모두 <b className="text-slate-100">1,000칩</b>으로 시작하며, 한쪽의 칩이 모두 없어지면 매치가 끝납니다.
      </p>
      <p>
        <b className="text-slate-100">블라인드</b> 10/20에서 시작해 {HANDS_PER_LEVEL}핸드마다 오릅니다: {BLIND_LEVELS.map(([s, b]) => `${s}/${b}`).join(' → ')}. 딜러 버튼은 매 핸드 번갈아 옮겨집니다.
      </p>
      <p>
        <b className="text-slate-100">헤즈업 순서</b> — 딜러 버튼이 스몰 블라인드를 내고 프리플롭에서 먼저 행동합니다. 플롭·턴·리버에서는 빅 블라인드가 먼저, 버튼이 마지막에 행동합니다. 프리플롭에서 스몰 블라인드가 콜만 하면 빅 블라인드에게 체크/레이즈 기회가 있습니다.
      </p>
      <p>
        <b className="text-slate-100">행동</b> — 폴드 · 체크(앞선 베팅이 없을 때) · 콜 · 벳/레이즈 · 올인. 최소 벳은 빅 블라인드, 최소 레이즈는 직전 벳/레이즈 증가분 이상이어야 합니다(예: 20에서 60으로 레이즈했다면 다음 레이즈는 100 이상). 칩이 모자라면 그보다 적게 올인할 수 있고, 이 짧은 올인은 최소 레이즈 기준을 바꾸지 않습니다.
      </p>
      <p>
        <b className="text-slate-100">올인과 반환</b> — 상대가 받을 수 없는 초과 베팅(콜되지 않은 금액)은 즉시 돌려받습니다. 더 이상 베팅할 사람이 없으면 남은 보드가 자동으로 공개됩니다. 블라인드보다 칩이 적으면 가진 만큼만 내고 올인이 됩니다.
      </p>
      <p>
        <b className="text-slate-100">쇼다운</b> — 내 카드 2장과 공용 카드 5장, 7장 중 가장 좋은 5장으로 겨룹니다. 족보 순서: 로열 플러시 &gt; 스트레이트 플러시 &gt; 포카드 &gt; 풀하우스 &gt; 플러시 &gt; 스트레이트 &gt; 트리플 &gt; 투페어 &gt; 원페어 &gt; 하이카드. 같은 족보는 구성 카드의 숫자, 그다음 키커 순으로 비교하며 무늬는 따지지 않습니다. A는 가장 높은 카드이지만 A-2-3-4-5(휠) 스트레이트에서는 1로 쓰입니다(가장 낮은 스트레이트). 완전히 같으면 팟을 똑같이 나눕니다.
      </p>
      <p>
        <b className="text-slate-100">AI 레벨</b> — Lv.1은 자기 패만 보고 판단합니다. 레벨이 오를수록 프리플롭 핸드 차트, 상대 레인지를 가정한 몬테카를로 승률 계산, 팟 오즈와 스택 대비 팟 비율(SPR), 포지션, 보드 텍스처에 맞춘 베팅 크기, 블러프·세미블러프를 더 정교하게 씁니다. Lv.5는 모든 선택지의 기대 칩을 계산하고, 블라인드가 높아지면 푸시/폴드로 전환하며, 이번 매치에서 내가 보인 성향(참여율·공격성·폴드 빈도)을 기억해 약점을 파고듭니다. 매치 도중 레벨을 바꾸면 다음 행동부터 적용됩니다.
      </p>
      <p>
        <b className="text-slate-100">이어하기</b> — 매치는 자동 저장됩니다. 아직 나오지 않은 카드는 저장하지 않으며, 이어할 때 보이지 않은 카드만 새로 섞어 공정하게 진행합니다. 승률 도우미는 AI의 패를 보지 않고 무작위 상대를 가정해 계산합니다.
      </p>
    </>
  );

  const facts = [
    { label: '핸드', value: String(match.hand.no) },
    { label: '최대 팟', value: fmt(match.biggestPot) },
    { label: 'AI', value: spec.label(level) },
  ];

  const copyLog = () => {
    const lines = [
      `텍사스 홀덤 · AI ${spec.label(level)} ${spec.tier(level)} · ${match.winner === 0 ? '승리' : '패배'} (${match.hand.no}핸드)`,
      ...match.history.map((e) => `#${e.no} ${e.winner === 0 ? '나' : e.winner === 1 ? 'AI' : '분할'} · ${e.how} · 팟 ${e.pot} · ${e.net > 0 ? '+' : ''}${e.net}`),
    ];
    void navigator.clipboard?.writeText(lines.join('\n')).then(
      () => setCopied(true),
      () => onToast('error', '복사하지 못했습니다'),
    );
  };

  return (
    <>
      <CardTableLayout
        gameId={gameId}
        status={status}
        level={{ value: level, onChange: onChangeLevel }}
        felt="green"
        table={table}
        panel={panel}
        actions={actions}
        rules={rules}
        onExit={onExit}
      />
      <ConfirmDialog
        open={confirm === 'new'}
        title="새 매치를 시작할까요?"
        body="진행 중인 매치는 기권패로 기록됩니다."
        confirmLabel="새 매치"
        tone="danger"
        onConfirm={() => {
          setConfirm(null);
          if (match.winner === null && match.history.length > 0) {
            onRecordResult({ outcome: 'loss', summary: `${match.hand.no}핸드 · 기권`, moves: match.hand.no });
          }
          restart();
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'resign'}
        title="기권할까요?"
        body="이번 매치는 패배로 기록됩니다."
        confirmLabel="기권"
        tone="danger"
        onConfirm={resign}
        onCancel={() => setConfirm(null)}
      />
      <ResultDialog
        open={resultOpen}
        outcome={match.winner === 0 ? 'win' : 'loss'}
        title={match.winner === 0 ? '매치 승리' : '매치 패배'}
        reason={
          match.winner === 0
            ? `${match.hand.no}핸드 만에 AI의 칩을 모두 가져왔습니다.`
            : resigned
              ? `${match.hand.no}핸드째에 기권했습니다.`
              : `${match.hand.no}핸드 만에 칩을 모두 잃었습니다.`
        }
        facts={facts}
        emblem={<ChipEmblem className="w-16 h-16" />}
        copied={copied}
        onRematch={restart}
        onCopy={copyLog}
        onReview={() => setResultOpen(false)}
        onExit={onExit}
      />
    </>
  );
};

export default HoldemGame;
