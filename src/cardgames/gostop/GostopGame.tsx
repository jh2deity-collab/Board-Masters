import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardGameProps } from '../shared/types';
import { CardTableLayout, type TableAction } from '../shared/CardTableLayout';
import { ConfirmDialog, Dialog } from '../../components/game/MatchUI';
import { IconBulb, IconRefresh } from '../../components/Icons';
import { CARD_LEVELS } from '../../engines/ladders';
import { sound } from '../../utils/sound';
import {
  CARDS,
  type GsEvent,
  type GsState,
  type TurnRecord,
  type HandAction,
  type Player,
  type Settlement,
  GUKJIN,
  canBomb,
  setGukjinPi,
  canShake,
  chooseFlip,
  collect,
  createGame,
  declareGo,
  declareStop,
  eventLabel,
  flipCard,
  floorMatches,
  interchangeable,
  migrateState,
  monthOf,
  nextStake,
  playHand,
  scoreCaptures,
  settle,
  toSave,
} from './engine';
import { aiHint } from './ai';
import { type CardAIJob, type CardAIResult, requestCardAI } from '../../utils/cardAiClient';
import { HwatuCard } from './HwatuCard';
import { GostopRules } from './Rules';

/* ------------------------------------------------------------------ */
/* Local styles (keyframes for banners / deal)                          */
/* ------------------------------------------------------------------ */

const STYLE = `
@keyframes gs-pop {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.6); }
  18% { opacity: 1; transform: translate(-50%, -50%) scale(1.08); }
  30% { transform: translate(-50%, -50%) scale(1); }
  80% { opacity: 1; }
  100% { opacity: 0; transform: translate(-50%, -58%) scale(1); }
}
@keyframes gs-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes gs-breathe { 0%,100% { box-shadow: 0 0 0 1px rgba(222,196,134,.5), 0 0 0 0 rgba(222,196,134,.0);} 50% { box-shadow: 0 0 0 1px rgba(222,196,134,.9), 0 0 18px 2px rgba(222,196,134,.35);} }
.gs-banner { animation: gs-pop 1.5s cubic-bezier(.2,.8,.2,1) both; }
.gs-rise { animation: gs-rise .28s cubic-bezier(.2,.8,.2,1) both; }
.gs-breathe { animation: gs-breathe 1.6s ease-in-out infinite; }
`;

/* ------------------------------------------------------------------ */
/* FLIP animation: cards glide from where they were last render         */
/* ------------------------------------------------------------------ */

interface Box {
  x: number;
  y: number;
  w: number;
}

/**
 * Untransformed, page-relative layout box. Ignoring transforms keeps hover lifts and
 * running animations from being mistaken for movement; page coordinates ignore scrolling.
 */
const boxOf = (el: HTMLElement): Box => {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth };
};

function useCardMotion(dealKey: string) {
  const els = useRef(new Map<string, HTMLElement>());
  const boxes = useRef(new Map<string, Box>());
  const dealt = useRef<string | null>(null);

  const reg = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) els.current.set(key, el);
      else els.current.delete(key);
    },
    [],
  );

  // layout changes without a render (resize, fonts) must not animate later
  useEffect(() => {
    const remeasure = () => {
      const next = new Map<string, Box>();
      els.current.forEach((el, key) => next.set(key, boxOf(el)));
      boxes.current = next;
    };
    window.addEventListener('resize', remeasure);
    document.fonts?.ready.then(remeasure).catch(() => undefined);
    return () => window.removeEventListener('resize', remeasure);
  }, []);

  useLayoutEffect(() => {
    const next = new Map<string, Box>();
    const dealing = dealt.current !== dealKey;
    const pileEl = els.current.get('pile');
    const origin = pileEl ? boxOf(pileEl) : null;
    let n = 0;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    els.current.forEach((el, key) => {
      const r = boxOf(el);
      next.set(key, r);
      if (key === 'pile' || reduce || r.w === 0) return;
      const p = dealing ? origin : boxes.current.get(key);
      if (!p) {
        el.animate([{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
        return;
      }
      const dx = p.x - r.x;
      const dy = p.y - r.y;
      const sx = p.w / r.w;
      if (!dealing && Math.abs(dx) < 10 && Math.abs(dy) < 10 && Math.abs(sx - 1) < 0.08) return;
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx})`, transformOrigin: 'top left', zIndex: 40, opacity: dealing ? 0.4 : 1 },
          { transform: 'translate(0px, 0px) scale(1)', transformOrigin: 'top left', zIndex: 40, opacity: 1 },
        ],
        { duration: dealing ? 420 : 480, delay: dealing ? (n++ % 48) * 22 : 0, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' },
      );
    });
    boxes.current = next;
    if (dealing && els.current.size > 1) dealt.current = dealKey;
  });

  return reg;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

const NAMES: Record<Player, string> = { 0: '나', 1: 'AI' };
const CAT_ORDER = ['gwang', 'yeol', 'tti', 'pi'] as const;
const CAT_LABEL = { gwang: '광', yeol: '열끗', tti: '띠', pi: '피' } as const;

/** Group captured cards by category (국진 goes where it scores). */
function groupCaps(ids: readonly number[], gukjinPi: boolean | null | undefined) {
  const s = scoreCaptures(ids, gukjinPi);
  const g: Record<(typeof CAT_ORDER)[number], number[]> = { gwang: [], yeol: [], tti: [], pi: [] };
  for (const id of ids) {
    const c = CARDS[id];
    if (c.gukjin && s.gukjinAsPi) g.pi.push(id);
    else g[c.kind].push(id);
  }
  for (const k of CAT_ORDER) g[k].sort((a, b) => a - b);
  return { groups: g, score: s };
}

function groupFloor(ids: readonly number[]) {
  const map = new Map<number, number[]>();
  for (const id of ids) {
    const m = monthOf(id);
    if (!map.has(m)) map.set(m, []);
    map.get(m)!.push(id);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

const BIG_EVENTS: GsEvent['type'][] = [
  'ppeok',
  'jjok',
  'ttadak',
  'sseul',
  'bomb',
  'shake',
  'ppeokTake',
  'jaPpeok',
  'go',
  'chongtong',
  'firstPpeok',
  'chainPpeok',
  'triplePpeok',
];
/** Special 뻑 events replace the plain '뻑' in a banner. */
const PPEOK_SPECIAL: GsEvent['type'][] = ['firstPpeok', 'chainPpeok', 'triplePpeok'];

function resultSummary(s: GsState): { outcome: 'win' | 'loss' | 'draw'; summary: string } {
  const r = s.result;
  if (!r || r.kind === 'nagari') return { outcome: 'draw', summary: '나가리' };
  const st = r.settlement;
  const bits: string[] = [];
  if (st.chongtong) bits.push('총통');
  if (st.triplePpeok) bits.push('3뻑');
  if (st.goCount) bits.push(`${st.goCount}고`);
  if (st.bonus) bits.push(`뻑 보너스 +${st.bonus}`);
  if (st.stake > 1) bits.push(`배판 ×${st.stake}`);
  const baks = [st.piBak && '피박', st.gwangBak && '광박', st.meongBak && '멍박', st.goBak && '고박'].filter(Boolean) as string[];
  const tail = baks.length ? ` (${baks.join('·')})` : '';
  const win = r.winner === 0;
  bits.push(`${st.total}점 ${win ? '승리' : '패배'}${tail}`);
  return { outcome: win ? 'win' : 'loss', summary: bits.join(' · ') };
}

interface Saved {
  v: 1;
  state: GsState;
  nextLeader: Player;
}

function restore(x: unknown): Saved | null {
  if (!x || typeof x !== 'object') return null;
  const s = x as Partial<Saved>;
  if (s.v !== 1) return null;
  const state = migrateState(s.state); // older saves are upgraded; anything malformed → new game
  if (!state) return null;
  return { v: 1, state: { ...state, events: [] }, nextLeader: s.nextLeader === 1 ? 1 : 0 };
}

/* ------------------------------------------------------------------ */
/* Component                                                            */
/* ------------------------------------------------------------------ */

const GostopGame: React.FC<CardGameProps> = ({
  gameId,
  level,
  onChangeLevel,
  savedSession,
  onSaveSession,
  onRecordResult,
  onToast,
  onExit,
}) => {
  const initial = useMemo(() => restore(savedSession), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState<GsState>(() => initial?.state ?? createGame(Math.random, 0));
  const [nextLeader, setNextLeader] = useState<Player>(initial?.nextLeader ?? 0);
  const [selected, setSelected] = useState<number | null>(null);
  const [prompt, setPrompt] = useState<null | { type: 'bomb' | 'shake'; card: number; month: number }>(null);
  const [hoverMonth, setHoverMonth] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ key: number; player: Player; items: string[]; sub?: string } | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [hint, setHint] = useState<{ key: string; action: HandAction } | null>(null);

  const levelRef = useRef(level);
  levelRef.current = level;
  const recorded = useRef<string | null>(null);
  const savedKey = useRef<string>('');
  const reg = useCardMotion(state.gid);

  const spec = CARD_LEVELS.gostop;
  const aiName = spec ? `AI · ${spec.label(level)}` : 'AI';

  useEffect(() => {
    if (initial) onToast('info', '진행 중이던 판을 이어서 합니다.');
    else sound.play('deal');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- the turn driver ---------- */
  useEffect(() => {
    if (state.phase === 'over') return;
    const ai = state.turn === 1;
    const lv = levelRef.current;
    let delay = 0;
    let step: (() => GsState) | null = null;
    // AI decisions are searched in the background now and applied when the animation delay ends.
    let job: { request: CardAIJob; apply: (r: CardAIResult) => GsState } | null = null;
    switch (state.phase) {
      case 'play':
        if (ai)
          job = {
            request: { kind: 'gostop.action', state, level: lv },
            apply: (r) => {
              sound.play('place');
              return playHand(state, r as HandAction);
            },
          };
        delay = 760;
        break;
      case 'flip':
        delay = 430;
        step = () => {
          sound.play('deal');
          return flipCard(state);
        };
        break;
      case 'chooseFlip':
        if (ai) job = { request: { kind: 'gostop.flip', state, level: lv }, apply: (r) => chooseFlip(state, r as number) };
        delay = 600;
        break;
      case 'collect':
        delay = state.pending && state.pending.captures.length ? 620 : 360;
        step = () => {
          if (state.pending?.captures.length) sound.play('capture');
          return collect(state);
        };
        break;
      case 'goStop':
        if (ai)
          job = {
            request: { kind: 'gostop.go', state, level: lv },
            apply: (r) => {
              const d = r as 'go' | 'stop';
              sound.play(d === 'go' ? 'chip' : 'check');
              return d === 'go' ? declareGo(state) : declareStop(state);
            },
          };
        delay = 950;
        break;
    }
    if (!job && !step) return;

    let alive = true;
    let timer = 0;
    const req = job ? requestCardAI(job.request) : null;
    const wait = new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, delay);
    });
    Promise.all([wait, req ? req.promise : null])
      .then(([, result]) => {
        if (!alive) return;
        if (job) setState(job.apply(result as CardAIResult));
        else if (step) setState(step());
      })
      .catch(() => {
        /* a failed AI decision leaves the table as it is; the player can start a new game */
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      req?.cancel();
    };
  }, [state]);

  /* ---------- banners for events ---------- */
  useEffect(() => {
    const evs = state.events;
    if (!evs.length) return;
    let big = evs.filter((e) => BIG_EVENTS.includes(e.type));
    if (big.some((e) => PPEOK_SPECIAL.includes(e.type))) big = big.filter((e) => e.type !== 'ppeok');
    const steal = evs.find((e) => e.type === 'steal');
    if (!big.length) return;
    const player = big[0].player;
    const subs: string[] = [];
    if (steal) subs.push(`피 ${steal.count}장 ${steal.player === 0 ? '가져옴' : '뺏김'}`);
    for (const e of big)
      if (e.type === 'firstPpeok' || e.type === 'chainPpeok') subs.push(`이기면 +${e.count}점 보너스`);
      else if (e.type === 'triplePpeok') subs.push('세 번째 뻑 · 그 자리에서 승리');
    setBanner({
      key: state.eventSeq,
      player,
      items: big.map(eventLabel),
      sub: subs.length ? subs.join(' · ') : undefined,
    });
    if (big.some((e) => e.type === 'ppeok')) sound.play('illegal');
    const t = window.setTimeout(() => setBanner((b) => (b && b.key === state.eventSeq ? null : b)), 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.eventSeq]);

  /* ---------- persistence + result ---------- */
  useEffect(() => {
    if (state.phase === 'over') {
      if (recorded.current === state.gid) return;
      recorded.current = state.gid;
      onSaveSession(null);
      const { outcome, summary } = resultSummary(state);
      onRecordResult({ outcome, summary, moves: state.turnNo });
      const r = state.result;
      const leader: Player = r && r.kind === 'win' ? r.winner : state.leader;
      setNextLeader(leader);
      window.setTimeout(() => sound.play(outcome === 'win' ? 'win' : outcome === 'loss' ? 'lose' : 'check'), 250);
      return;
    }
    if ((state.phase === 'play' || state.phase === 'goStop') && !state.pending) {
      const key = `${state.gid}:${state.turnNo}:${state.phase}`;
      if (savedKey.current === key) return;
      savedKey.current = key;
      onSaveSession({ v: 1, state: toSave(state), nextLeader } satisfies Saved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Open the result dialog once per finished game. Kept separate from the recording effect so
  // later state updates (deal animation, 총통 on the opening hand) cannot cancel the timer.
  useEffect(() => {
    if (state.phase !== 'over') return;
    const t = window.setTimeout(() => setResultOpen(true), 1100);
    return () => window.clearTimeout(t);
  }, [state.phase, state.gid]);

  /* ---------- player input ---------- */
  const myTurn = state.turn === 0 && state.phase === 'play';
  const choosingFlip = state.turn === 0 && state.phase === 'chooseFlip';
  const deciding = state.turn === 0 && state.phase === 'goStop';

  const doPlay = (a: HandAction) => {
    setSelected(null);
    setPrompt(null);
    setHoverMonth(null);
    sound.play('place');
    setState((s) => playHand(s, a));
  };

  const onHandClick = (id: number) => {
    if (!myTurn) {
      sound.play('illegal');
      return;
    }
    if (selected === id) {
      setSelected(null);
      return;
    }
    const m = monthOf(id);
    if (canBomb(state, m)) {
      setSelected(null);
      setPrompt({ type: 'bomb', card: id, month: m });
      return;
    }
    if (canShake(state, m)) {
      setSelected(null);
      setPrompt({ type: 'shake', card: id, month: m });
      return;
    }
    setPrompt(null);
    const matches = floorMatches(state, m);
    if (matches.length === 2 && !interchangeable(matches[0], matches[1])) {
      sound.play('click');
      setSelected(id);
      return;
    }
    if (matches.length === 2) {
      // Same-value 피 on the floor: either one scores the same, so take the first without asking
      doPlay({ type: 'play', card: id, target: matches[0] });
      return;
    }
    doPlay({ type: 'play', card: id });
  };

  const onFloorClick = (id: number) => {
    if (choosingFlip && state.pending?.flipChoices.includes(id)) {
      sound.play('click');
      setState((s) => chooseFlip(s, id));
      return;
    }
    if (myTurn && selected !== null && monthOf(id) === monthOf(selected)) {
      doPlay({ type: 'play', card: selected, target: id });
    }
  };

  const onDummy = () => {
    if (!myTurn || state.dummies[0] <= 0) return;
    doPlay({ type: 'dummy' });
  };

  const decide = (go: boolean) => {
    if (!deciding) return;
    sound.play(go ? 'chip' : 'check');
    setState((s) => (go ? declareGo(s) : declareStop(s)));
  };

  const startNew = () => {
    setConfirmNew(false);
    setResultOpen(false);
    setSelected(null);
    setPrompt(null);
    setBanner(null);
    onSaveSession(null);
    const leader = state.phase === 'over' ? nextLeader : state.leader;
    const stake = state.phase === 'over' ? nextStake(state) : state.stake;
    setState(createGame(Math.random, leader, stake));
    sound.play('deal');
  };

  // keyboard: G / S for 고·스톱
  useEffect(() => {
    if (!deciding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'g' || e.key === 'G') decide(true);
      if (e.key === 's' || e.key === 'S') decide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ---------- derived view data ---------- */
  const mine = useMemo(() => groupCaps(state.caps[0], state.gukjinPi), [state.caps, state.gukjinPi]);
  const theirs = useMemo(() => groupCaps(state.caps[1], state.gukjinPi), [state.caps, state.gukjinPi]);
  const floorGroups = useMemo(() => groupFloor(state.floor), [state.floor]);
  const floorMonths = useMemo(() => new Set(state.floor.map(monthOf)), [state.floor]);
  const capturing = state.phase === 'collect' ? new Set(state.pending?.captures ?? []) : new Set<number>();
  // the card(s) that moved last: the placed hand card(s) and the flipped card
  const lastMoved = new Set(state.lastPlayed ?? []);
  const flipChoices = choosingFlip ? new Set(state.pending?.flipChoices ?? []) : new Set<number>();
  const targetMonth = selected !== null ? monthOf(selected) : null;
  const lit = targetMonth ?? (myTurn ? hoverMonth : null);

  const status: { label: string; tone: 'mine' | 'ai' | 'over' | 'idle' } =
    state.phase === 'over'
      ? { label: '판 종료', tone: 'over' }
      : deciding
        ? { label: '고 · 스톱 선택', tone: 'mine' }
        : state.turn === 0
          ? { label: myTurn ? '내 차례' : '진행 중', tone: 'mine' }
          : { label: 'AI 차례', tone: 'ai' };

  const stopNow = deciding ? settle(state, 0) : null;

  const turnKey = `${state.gid}:${state.turnNo}`;
  const shownHint = myTurn && hint && hint.key === turnKey ? hint.action : null;
  const hintCard = shownHint?.type === 'play' ? shownHint.card : null;
  const hintMonth = shownHint?.type === 'bomb' ? shownHint.month : null;
  const hintTarget = shownHint?.type === 'play' ? (shownHint.target ?? null) : null;
  const showHint = () => {
    if (!myTurn) return;
    const a = aiHint(state);
    if (!a) return;
    sound.play('click');
    setSelected(null);
    setPrompt(null);
    setHint({ key: turnKey, action: a });
  };

  const actions: TableAction[] = [
    {
      key: 'hint',
      label: '힌트',
      icon: <IconBulb className="w-[18px] h-[18px]" />,
      disabled: !myTurn,
      onClick: showHint,
    },
    {
      key: 'review',
      label: '기록',
      onClick: () => setReviewOpen(true),
    },
    // 9월 국진 holder chooses on their turn: 멍 (열끗, safe) or 피 (쌍피, the opponent may take it)
    ...(myTurn && state.caps[0].includes(GUKJIN)
      ? ([
          {
            key: 'gukMeong',
            label: state.gukjinPi === false ? '국진 · 멍 ✓' : '국진 · 멍',
            onClick: () => setState((s) => setGukjinPi(s, false)),
          },
          {
            key: 'gukPi',
            label: state.gukjinPi === true ? '국진 · 피 ✓' : '국진 · 피',
            onClick: () => setState((s) => setGukjinPi(s, true)),
          },
        ] as TableAction[])
      : []),
    {
      key: 'new',
      label: '새 판',
      icon: <IconRefresh className="w-[18px] h-[18px]" />,
      onClick: () => (state.phase === 'over' ? startNew() : setConfirmNew(true)),
    },
  ];
  if (state.dummies[0] > 0 && state.phase !== 'over')
    actions.unshift({
      key: 'dummy',
      label: `패 넘기기 ${state.dummies[0]}`,
      primary: true,
      disabled: !myTurn,
      onClick: onDummy,
      icon: <span className="w-[18px] h-[18px] rounded-[4px] border-[1.6px] border-current" />,
    });

  /* ---------- table ---------- */
  const table = (
    <div className="relative flex-1 min-h-0 flex flex-col px-2.5 sm:px-5 pt-2.5 sm:pt-4 pb-2.5 sm:pb-4 gap-1.5 sm:gap-3 select-none">
      <style>{STYLE}</style>

      {/* AI side */}
      <div className="flex items-start gap-3">
        <SeatPlate
          name={aiName}
          active={state.turn === 1 && state.phase !== 'over'}
          thinking={state.turn === 1 && (state.phase === 'play' || state.phase === 'goStop')}
          score={theirs.score.base}
          go={state.goCount[1]}
          shakes={state.shakes[1]}
          ai
        />
        <div className="flex-1 min-w-0 flex justify-end">
          <div className="flex">
            {state.hands[1].map((id, i) => (
              <HwatuCard
                key={id}
                elRef={reg(`c${id}`)}
                faceDown
                className={`w-[18px] sm:w-[30px] ${i ? '-ml-[11px] sm:-ml-[14px]' : ''}`}
              />
            ))}
          </div>
        </div>
      </div>
      <CaptureStrip groups={theirs.groups} score={theirs.score} reg={reg} tone="ai" lastMoved={lastMoved} />

      {/* Floor */}
      <div className="relative flex-1 min-h-[120px] sm:min-h-[210px] flex items-center gap-2.5 sm:gap-5 py-1 sm:py-2">
        <div className="shrink-0 flex flex-col items-center gap-1.5 self-center">
          <div
            className={`relative w-[34px] sm:w-[54px] ${myTurn && state.dummies[0] > 0 ? 'cursor-pointer' : ''}`}
            onClick={myTurn && state.dummies[0] > 0 ? onDummy : undefined}
            title={myTurn && state.dummies[0] > 0 ? '패 넘기기 (뒤집기만 하기)' : `더미 ${state.pile.length}장`}
          >
            {state.pile.length > 2 && (
              <div className="absolute inset-0 translate-x-[5px] -translate-y-[5px]">
                <HwatuCard faceDown className="w-full" />
              </div>
            )}
            {state.pile.length > 1 && (
              <div className="absolute inset-0 translate-x-[2.5px] -translate-y-[2.5px]">
                <HwatuCard faceDown className="w-full" />
              </div>
            )}
            <div ref={reg('pile')} className="relative w-full aspect-[5/8]">
              {state.pile.length > 0 ? (
                <HwatuCard key={state.pile[0]} elRef={reg(`c${state.pile[0]}`)} faceDown className="w-full" />
              ) : (
                <div className="w-full h-full rounded-[9%] border border-dashed border-white/15" />
              )}
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-black/35 text-[10px] sm:text-[11px] text-slate-300 tabular-nums">
            {state.pile.length}장
          </span>
          {state.stake > 1 && (
            <span
              className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-300/30 text-[10px] sm:text-[11px] font-bold text-amber-100 tabular-nums"
              title="나가리 다음 판이라 점수가 배로 계산됩니다"
            >
              배판 ×{state.stake}
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-wrap content-center justify-center gap-x-2.5 gap-y-3 sm:gap-x-4 sm:gap-y-4">
          {floorGroups.length === 0 && <span className="text-xs text-slate-400">바닥이 비었습니다</span>}
          {floorGroups.map(([m, ids]) => {
            const ppeok = state.ppeokOwner[m] !== -1 && ids.length >= 3;
            const glowMonth = lit === m;
            const choosing = ids.some((id) => flipChoices.has(id)) || (myTurn && selected !== null && targetMonth === m);
            return (
              <div key={m} className="relative flex items-end">
                {ids.map((id, i) => {
                  const clickable = flipChoices.has(id) || (selected !== null && monthOf(id) === targetMonth && myTurn);
                  const hinted = hintTarget === id;
                  return (
                    <HwatuCard
                      key={id}
                      id={id}
                      elRef={reg(`c${id}`)}
                      onClick={clickable ? () => onFloorClick(id) : undefined}
                      glow={glowMonth || flipChoices.has(id) || capturing.has(id)}
                      selected={capturing.has(id)}
                      recent={lastMoved.has(id) && !capturing.has(id)}
                      className={`w-[clamp(36px,11vw,46px)] sm:w-[52px] lg:w-[60px] ${i ? (choosing ? 'ml-1.5' : '-ml-[clamp(24px,7.4vw,30px)] sm:-ml-[34px] lg:-ml-[38px]') : ''} ${
                        clickable || hinted ? 'gs-breathe rounded-[9%]' : ''
                      }`}
                      style={{ zIndex: i + 1, marginBottom: i * 3 }}
                    />
                  );
                })}
                {ppeok && (
                  <span className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 px-1.5 py-px rounded-full bg-rose-600 text-[10px] font-bold text-white shadow">
                    뻑
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {banner && (
          <div
            key={banner.key}
            className="gs-banner pointer-events-none absolute left-1/2 top-1/2 z-50 flex flex-col items-center gap-1 px-7 py-3 rounded-[18px] bg-[#1a1210]/85 border border-cyan-300/30 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.8)] backdrop-blur-[2px]"
            role="status"
          >
            <span className="text-[11px] tracking-[0.2em] text-slate-400">{NAMES[banner.player]}</span>
            <span
              className={`font-display font-bold text-4xl sm:text-5xl leading-none ${
                banner.player === 0 ? 'text-cyan-200' : 'text-rose-200'
              }`}
            >
              {banner.items.join(' · ')}!
            </span>
            {banner.sub && <span className="text-xs text-slate-300 mt-0.5">{banner.sub}</span>}
          </div>
        )}
      </div>

      {/* Player side */}
      <div className="flex items-end gap-3">
        <SeatPlate
          name="나"
          active={state.turn === 0 && state.phase !== 'over'}
          score={mine.score.base}
          go={state.goCount[0]}
          shakes={state.shakes[0]}
        />
        <div className="flex-1 min-w-0">
          <CaptureStrip groups={mine.groups} score={mine.score} reg={reg} tone="me" lastMoved={lastMoved} />
        </div>
      </div>

      <div className="relative">
        <PromptBar
          state={state}
          selected={selected}
          prompt={prompt}
          deciding={deciding}
          choosingFlip={choosingFlip}
          stopNow={stopNow}
          onCancel={() => {
            setSelected(null);
            setPrompt(null);
          }}
          onBomb={(month) => doPlay({ type: 'bomb', month })}
          onShake={(card, shake) => doPlay({ type: 'play', card, shake })}
          onPlainPlay={(card) => {
            setPrompt(null);
            if (floorMatches(state, monthOf(card)).length === 2) setSelected(card);
            else doPlay({ type: 'play', card });
          }}
          onDecide={decide}
        />
        <div>
          <div className="flex justify-center sm:flex-wrap sm:gap-2">
            {state.hands[0].map((id, hi) => {
              const m = monthOf(id);
              const match = floorMatches(state, m).length > 0;
              const hinted = hintCard === id || hintMonth === m;
              return (
                <HwatuCard
                  key={id}
                  id={id}
                  elRef={reg(`c${id}`)}
                  onClick={() => onHandClick(id)}
                  onHover={(on) => setHoverMonth(on ? m : null)}
                  disabled={!myTurn}
                  selected={selected === id || prompt?.card === id}
                  glow={myTurn && match}
                  dimmed={false}
                  style={{ zIndex: hi + 1 }}
                  className={`w-[clamp(30px,9.6vw,40px)] sm:w-[60px] lg:w-[64px] ${hi ? 'max-sm:-ml-[clamp(4px,1.6vw,8px)]' : ''} ${hinted ? 'gs-breathe rounded-[9%] -translate-y-2.5 ring-2 ring-cyan-300 ring-offset-2 ring-offset-[#2a1416]' : ''}`}
                  title={`${CARDS[id].label}${match ? ' · 바닥과 맞음' : ''}`}
                />
              );
            })}
            {state.hands[0].length === 0 && state.phase !== 'over' && (
              <span className="text-xs text-slate-400 py-6">손패를 모두 냈습니다</span>
            )}
          </div>
        </div>
        {myTurn && !selected && !prompt && (
          <p className="mt-1.5 sm:mt-2 text-center text-[10px] sm:text-[11px] text-slate-400 truncate">
            {shownHint ? (
              <>
                <b className="text-cyan-200 font-semibold">추천</b> · {hintText(state, shownHint)}
              </>
            ) : floorMonths.size && state.hands[0].some((id) => floorMonths.has(monthOf(id))) ? (
              '빛나는 패는 바닥과 짝이 맞습니다 · 낼 패를 누르세요'
            ) : (
              '맞는 패가 없습니다 · 바닥에 버릴 패를 고르세요'
            )}
          </p>
        )}
      </div>
    </div>
  );

  /* ---------- side panel ---------- */
  const panel = (
    <div className="flex flex-col gap-4">
      <ScoreCard
        title="나"
        groups={mine.groups}
        score={mine.score}
        go={state.goCount[0]}
        shakes={state.shakes[0]}
        ppeok={state.ppeokCount[0]}
        bonus={state.bonus[0]}
        hi={state.turn === 0 && state.phase !== 'over'}
      />
      <ScoreCard
        title={aiName}
        groups={theirs.groups}
        score={theirs.score}
        go={state.goCount[1]}
        shakes={state.shakes[1]}
        ppeok={state.ppeokCount[1]}
        bonus={state.bonus[1]}
        hi={state.turn === 1 && state.phase !== 'over'}
      />
      <div>
        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
          <span className="font-semibold tracking-wide">진행 기록</span>
          <span className="tabular-nums">{state.turnNo}턴</span>
        </div>
        {state.log.length === 0 ? (
          <p className="text-xs text-slate-500 leading-relaxed">
            {state.turn === 0 ? '먼저 패를 내세요. 7점 이상이 되면 고 또는 스톱을 고릅니다.' : 'AI가 선입니다.'}
          </p>
        ) : (
          <ol className="space-y-1 text-[12px] leading-snug">
            {state.log
              .slice(-8)
              .reverse()
              .map((l, i) => (
                <li key={`${l.n}-${i}`} className={`flex gap-2 ${i === 0 ? 'text-slate-200' : 'text-slate-400'}`}>
                  <span className={`shrink-0 w-6 ${l.p === 0 ? 'text-cyan-300/90' : 'text-rose-300/90'}`}>{NAMES[l.p]}</span>
                  <span className="min-w-0">{l.text}</span>
                </li>
              ))}
          </ol>
        )}
      </div>
    </div>
  );

  return (
    <>
      <CardTableLayout
        gameId={gameId}
        status={status}
        level={{ value: level, onChange: onChangeLevel }}
        felt="wine"
        onExit={onExit}
        rules={<GostopRules />}
        table={table}
        panel={panel}
        actions={actions}
      />
      <ConfirmDialog
        open={confirmNew}
        title="새 판을 시작할까요?"
        body="진행 중인 판은 기록 없이 끝납니다."
        confirmLabel="새 판"
        onConfirm={startNew}
        onCancel={() => setConfirmNew(false)}
      />
      <Dialog open={reviewOpen} onClose={() => setReviewOpen(false)} label="턴 기록" width="max-w-lg">
        <TurnReview history={state.history ?? []} />
      </Dialog>
      <ResultPanel
        open={resultOpen}
        state={state}
        aiName={aiName}
        onClose={() => setResultOpen(false)}
        onRematch={startNew}
        onExit={onExit}
      />
    </>
  );
};

export default GostopGame;

/** Korean particle after a word: (으)로 or 와/과, chosen by the final consonant. */
function josa(word: string, kind: 'ro' | 'wa'): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const fin = code >= 0 && code < 11172 ? code % 28 : 0;
  if (kind === 'wa') return word + (fin ? '과' : '와');
  return word + (fin && fin !== 8 ? '으로' : '로'); // ㄹ받침 takes 로
}

/** One line explaining a suggested move. */
function hintText(s: GsState, a: HandAction): string {
  if (a.type === 'dummy') return '패 넘기기 — 내기 좋은 패가 없어 뒤집기만 합니다';
  if (a.type === 'bomb') return `${a.month}월 폭탄 — 네 장을 모두 먹고 피를 뺏습니다`;
  const c = CARDS[a.card];
  const n = floorMatches(s, c.month).length;
  if (a.shake) return `${c.label} 흔들고 내기 — 이기면 ×2`;
  if (n === 0) return `${c.label} 버리기 — 상대에게 줄 위험이 가장 적습니다`;
  if (n === 3) return `${c.label} — 바닥 세 장을 모두 가져옵니다`;
  if (a.target !== undefined) return `${josa(c.label, 'ro')} ${CARDS[a.target].label} 가져오기`;
  return `${c.label} — 바닥의 ${c.month}월 패와 맞춥니다`;
}

/* ------------------------------------------------------------------ */
/* Pieces                                                               */
/* ------------------------------------------------------------------ */

const SeatPlate: React.FC<{
  name: string;
  active: boolean;
  thinking?: boolean;
  score: number;
  go: number;
  shakes: number;
  ai?: boolean;
}> = ({ name, active, thinking, score, go, shakes, ai }) => (
  <div
    className={`shrink-0 flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full border transition-colors ${
      active ? 'bg-black/40 border-cyan-300/45' : 'bg-black/25 border-white/[0.06]'
    }`}
  >
    <span
      className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold ${
        ai ? 'bg-rose-900/70 text-rose-100' : 'bg-cyan-900/70 text-cyan-100'
      }`}
    >
      {ai ? 'AI' : '나'}
    </span>
    <span className="hidden sm:inline text-xs text-slate-200 max-w-[110px] truncate">{name}</span>
    <span className="text-sm font-bold text-slate-50 tabular-nums">
      {score}
      <span className="text-[10px] font-medium text-slate-400 ml-0.5">점</span>
    </span>
    {go > 0 && <span className="px-1.5 py-px rounded-full bg-cyan-400/20 text-cyan-100 text-[10px] font-bold">{go}고</span>}
    {shakes > 0 && <span className="px-1.5 py-px rounded-full bg-rose-500/20 text-rose-100 text-[10px] font-bold">×{2 ** shakes}</span>}
    {thinking && (
      <span className="flex items-center gap-[3px]" aria-label="생각 중">
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-1 h-1 rounded-full bg-cyan-300 animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />
        ))}
      </span>
    )}
  </div>
);

/** Points each category currently earns (sets folded into their category). */
const categoryPoints = (score: ReturnType<typeof scoreCaptures>) => ({
  gwang: score.gwang,
  yeol: score.yeol + score.godori,
  tti: score.tti + score.hong + score.cheong + score.cho,
  pi: score.pi,
});

/** Overlap per card so every card still shows its month artwork; 피 packs tighter as it grows. */
const overlapClass = (k: (typeof CAT_ORDER)[number], n: number) =>
  k !== 'pi'
    ? '-ml-[12px] sm:-ml-[15px] lg:-ml-[17px]'
    : n > 12
      ? '-ml-[15px] sm:-ml-[24px] lg:-ml-[28px]'
      : '-ml-[13px] sm:-ml-[19px] lg:-ml-[22px]';

/** Captured cards laid out in labelled trays (광 · 열끗 · 띠 · 피) with counts and points. */
const CaptureStrip: React.FC<{
  groups: Record<'gwang' | 'yeol' | 'tti' | 'pi', number[]>;
  score: ReturnType<typeof scoreCaptures>;
  reg: (key: string) => (el: HTMLElement | null) => void;
  tone: 'me' | 'ai';
  lastMoved: Set<number>;
}> = ({ groups, score, reg, tone, lastMoved }) => {
  const pts = categoryPoints(score);
  return (
    <div className="flex flex-wrap items-stretch gap-1 sm:gap-2" aria-label={tone === 'me' ? '내가 딴 패' : '상대가 딴 패'}>
      {CAT_ORDER.map((k) => {
        const ids = groups[k];
        const count = k === 'pi' ? piCount(ids) : ids.length;
        return (
          <div
            key={k}
            className={`group/tray relative flex flex-col gap-0.5 sm:gap-1 rounded-lg sm:rounded-xl px-1 sm:px-1.5 pt-1 pb-1 sm:pb-1.5 border transition-colors ${
              ids.length
                ? 'bg-black/30 border-white/[0.08] hover:bg-black/40 hover:border-white/[0.16]'
                : 'bg-black/10 border-white/[0.04]'
            } ${k === 'pi' ? 'flex-1 min-w-[64px] sm:min-w-[88px]' : ''}`}
          >
            <div className="flex items-center justify-between gap-2 px-0.5 leading-none">
              <span className={`text-[10px] sm:text-[11px] font-semibold ${ids.length ? 'text-slate-200' : 'text-slate-500'}`}>
                {CAT_LABEL[k]}
              </span>
              <span className="text-[10px] sm:text-[11px] tabular-nums">
                <span className={ids.length ? 'text-slate-300' : 'text-slate-500'}>{count}</span>
                {pts[k] > 0 && <span className="ml-1 font-bold text-cyan-200">+{pts[k]}</span>}
              </span>
            </div>
            <div className="flex items-end min-h-[34px] sm:min-h-[54px] lg:min-h-[64px]">
              {ids.length === 0 ? (
                <div className="w-[21px] sm:w-[34px] lg:w-[40px] aspect-[5/8] rounded-[9%] border border-dashed border-white/[0.08]" />
              ) : (
                ids.map((id, i) => (
                  <HwatuCard
                    key={id}
                    id={id}
                    elRef={reg(`c${id}`)}
                    title={CARDS[id].label}
                    recent={lastMoved.has(id)}
                    style={{ zIndex: i + 1 }}
                    className={`w-[21px] sm:w-[34px] lg:w-[40px] transition-[margin,transform] duration-200 hover:-translate-y-1 ${
                      i ? `${overlapClass(k, ids.length)} group-hover/tray:-ml-[6px]` : ''
                    }`}
                  />
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

const piCount = (ids: number[]) => ids.reduce((a, id) => a + (CARDS[id].gukjin ? 2 : CARDS[id].piValue), 0);

const ScoreCard: React.FC<{
  title: string;
  groups: Record<'gwang' | 'yeol' | 'tti' | 'pi', number[]>;
  score: ReturnType<typeof scoreCaptures>;
  go: number;
  shakes: number;
  ppeok: number;
  bonus: number;
  hi: boolean;
}> = ({ title, groups, score, go, shakes, ppeok, bonus, hi }) => {
  const pts = { gwang: score.gwang, yeol: score.yeol + score.godori, tti: score.tti + score.hong + score.cheong + score.cho, pi: score.pi };
  const counts = { gwang: score.counts.gwang, yeol: score.counts.yeol, tti: score.counts.tti, pi: score.counts.pi };
  const goal = { gwang: 3, yeol: 5, tti: 5, pi: 10 };
  const all = [...groups.gwang, ...groups.yeol, ...groups.tti];
  const sets: { label: string; ids: number[]; done: boolean }[] = [
    { label: '고도리', ids: [4, 12, 29], done: score.godori > 0 },
    { label: '홍단', ids: [1, 5, 9], done: score.hong > 0 },
    { label: '청단', ids: [21, 33, 37], done: score.cheong > 0 },
    { label: '초단', ids: [13, 17, 25], done: score.cho > 0 },
  ];
  return (
    <section
      className={`rounded-2xl border px-3.5 pt-3 pb-3 transition-colors ${
        hi ? 'border-cyan-300/30 bg-cyan-400/[0.04]' : 'border-white/[0.06] bg-black/15'
      }`}
    >
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-semibold text-slate-100 truncate">{title}</span>
        <span className="font-display text-2xl font-bold text-slate-50 tabular-nums leading-none">
          {score.base}
          <span className="text-xs font-medium text-slate-400 ml-1">점</span>
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1 min-h-[18px]">
        {go > 0 && <Chip tone="brass">{go}고</Chip>}
        {shakes > 0 && <Chip tone="rose">흔들기·폭탄 ×{2 ** shakes}</Chip>}
        {ppeok > 0 && (
          <span title={ppeok >= 2 ? '한 번 더 뻑이면 3뻑으로 승리' : undefined}>
            <Chip tone="rose">뻑 {ppeok}/3</Chip>
          </span>
        )}
        {bonus > 0 && <Chip tone="brass">뻑 보너스 +{bonus}</Chip>}
        {score.base < 7 && go === 0 && <span className="text-[10px] text-slate-500">7점까지 {7 - score.base}점</span>}
      </div>
      <div className="mt-2 space-y-1.5">
        {CAT_ORDER.map((k) => (
          <div key={k} className="flex items-center gap-2">
            <span className="w-7 text-[11px] text-slate-400">{CAT_LABEL[k]}</span>
            <div className="flex-1 min-w-0 flex items-center h-[34px] overflow-hidden">
              {groups[k].length === 0 ? (
                <span className="text-[10px] text-slate-500">—</span>
              ) : (
                groups[k].map((id, i) => (
                  <HwatuCard key={id} id={id} title={CARDS[id].label} className={`w-[20px] ${i ? (k === 'pi' ? '-ml-[11px]' : '-ml-[6px]') : ''}`} />
                ))
              )}
            </div>
            <span className="w-11 text-right text-[11px] text-slate-400 tabular-nums">
              {counts[k]}
              <span className="text-slate-500">/{goal[k]}</span>
            </span>
            <span className={`w-8 text-right text-[12px] font-semibold tabular-nums ${pts[k] ? 'text-cyan-200' : 'text-slate-500'}`}>
              {pts[k] ? `+${pts[k]}` : '0'}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1">
        {sets.map((st) => {
          const n = st.ids.filter((id) => all.includes(id)).length;
          return (
            <span
              key={st.label}
              className={`px-1.5 py-px rounded-md text-[10px] tabular-nums ${
                st.done ? 'bg-cyan-400/20 text-cyan-100 font-semibold' : n ? 'bg-white/[0.06] text-slate-300' : 'bg-white/[0.03] text-slate-500'
              }`}
            >
              {st.label} {st.done ? '완성' : `${n}/3`}
            </span>
          );
        })}
      </div>
    </section>
  );
};

const Chip: React.FC<{ tone: 'brass' | 'rose'; children: React.ReactNode }> = ({ tone, children }) => (
  <span
    className={`px-1.5 py-px rounded-full text-[10px] font-semibold ${
      tone === 'brass' ? 'bg-cyan-400/20 text-cyan-100' : 'bg-rose-500/20 text-rose-100'
    }`}
  >
    {children}
  </span>
);

const PromptBar: React.FC<{
  state: GsState;
  selected: number | null;
  prompt: null | { type: 'bomb' | 'shake'; card: number; month: number };
  deciding: boolean;
  choosingFlip: boolean;
  stopNow: Settlement | null;
  onCancel: () => void;
  onBomb: (month: number) => void;
  onShake: (card: number, shake: boolean) => void;
  onPlainPlay: (card: number) => void;
  onDecide: (go: boolean) => void;
}> = ({ state, selected, prompt, deciding, choosingFlip, stopNow, onCancel, onBomb, onShake, onPlainPlay, onDecide }) => {
  // The prompt is a movable popup: drag the grip to place it anywhere; double-click the grip to put it back.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  // a new decision starts again at the default place
  useEffect(() => {
    setPos(null);
  }, [deciding]);
  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    if (!pos) setPos({ x: r.left, y: r.top });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = boxRef.current;
    if (!d || !el) return;
    const x = Math.min(Math.max(4, e.clientX - d.dx), window.innerWidth - el.offsetWidth - 4);
    const y = Math.min(Math.max(4, e.clientY - d.dy), window.innerHeight - el.offsetHeight - 4);
    setPos({ x, y });
  };
  const onGripUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  let body: React.ReactNode = null;
  if (deciding && stopNow) {
    const base = scoreCaptures(state.caps[0], state.gukjinPi).base;
    const go = state.goCount[0];
    body = (
      <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-5">
        <div className="text-center sm:text-left">
          <div className="text-[11px] tracking-[0.18em] text-cyan-300/90">{go ? `${go}고 이후` : '7점 달성'}</div>
          <div className="text-sm text-slate-100 mt-0.5">
            현재 <b className="tabular-nums">{base}점</b> · 지금 스톱하면{' '}
            <b className="text-cyan-200 tabular-nums">{stopNow.total}점</b>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">고 하면 +1점{go + 1 >= 3 ? ` · ${go + 1}고 ×${2 ** (go - 1)}` : ''}, 상대가 나면 고박</div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => onDecide(true)}
            className="px-6 py-2.5 rounded-full bg-gradient-to-b from-cyan-300 to-cyan-500 text-slate-950 text-sm font-bold shadow-[0_6px_18px_-6px_rgba(208,173,98,0.7)] hover:brightness-105 cursor-pointer"
          >
            고 <span className="text-[10px] opacity-60 ml-0.5">G</span>
          </button>
          <button
            type="button"
            onClick={() => onDecide(false)}
            className="px-6 py-2.5 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-sm font-bold cursor-pointer"
          >
            스톱 <span className="text-[10px] opacity-50 ml-0.5">S</span>
          </button>
        </div>
      </div>
    );
  } else if (choosingFlip) {
    body = <div className="text-sm text-slate-100">뒤집은 패가 두 장과 맞습니다 · <b className="text-cyan-200">가져올 패를 바닥에서 고르세요</b></div>;
  } else if (selected !== null) {
    body = (
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-100">
          {josa(CARDS[selected].label, 'wa')} 맞는 패가 두 장 · <b className="text-cyan-200">바닥에서 가져올 패를 고르세요</b>
        </span>
        <button type="button" onClick={onCancel} className="px-3 py-1 rounded-full border border-white/15 text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer">
          취소
        </button>
      </div>
    );
  } else if (prompt) {
    const m = prompt.month;
    body =
      prompt.type === 'bomb' ? (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <span className="text-sm text-slate-100">
            {m}월 세 장 + 바닥 한 장 · <b className="text-cyan-200">폭탄</b>으로 네 장을 모두 먹을까요?
          </span>
          <div className="flex gap-2">
            <PromptBtn primary onClick={() => onBomb(m)}>
              폭탄
            </PromptBtn>
            <PromptBtn onClick={() => onPlainPlay(prompt.card)}>한 장만 내기</PromptBtn>
            <PromptBtn ghost onClick={onCancel}>
              취소
            </PromptBtn>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <span className="text-sm text-slate-100">
            {m}월이 세 장 · <b className="text-cyan-200">흔들기</b>를 하면 이길 때 점수 ×2
          </span>
          <div className="flex gap-2">
            <PromptBtn primary onClick={() => onShake(prompt.card, true)}>
              흔들기
            </PromptBtn>
            <PromptBtn onClick={() => onShake(prompt.card, false)}>그냥 내기</PromptBtn>
            <PromptBtn ghost onClick={onCancel}>
              취소
            </PromptBtn>
          </div>
        </div>
      );
  }
  if (!body) return null;
  return (
    <div
      ref={boxRef}
      className={`gs-rise z-40 w-[min(calc(100vw-2rem),560px)] px-4 pb-3 pt-1.5 rounded-2xl bg-[#17110f]/92 border border-cyan-300/25 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] backdrop-blur-sm flex flex-col items-center text-center ${
        pos ? 'fixed' : 'absolute left-1/2 -translate-x-1/2 bottom-full mb-2'
      }`}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      role="dialog"
      aria-label="선택"
    >
      <div
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
        onDoubleClick={() => setPos(null)}
        title="끌어서 옮기기 · 더블클릭: 원래 위치"
        className="mb-1 flex items-center gap-1.5 px-6 py-0.5 cursor-move select-none touch-none text-[10px] text-slate-500 hover:text-slate-300"
      >
        <span aria-hidden className="tracking-[-0.2em]">⋮⋮</span>
        <span>끌어서 옮기기</span>
      </div>
      <div className="flex justify-center w-full">{body}</div>
    </div>
  );
};

const PromptBtn: React.FC<{ primary?: boolean; ghost?: boolean; onClick: () => void; children: React.ReactNode }> = ({
  primary,
  ghost,
  onClick,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-4 py-2 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
      primary
        ? 'bg-gradient-to-b from-cyan-300 to-cyan-500 text-slate-950 hover:brightness-105'
        : ghost
          ? 'text-slate-400 hover:text-slate-200'
          : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.14]'
    }`}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------------ */
/* Result                                                               */
/* ------------------------------------------------------------------ */

/** Turn-by-turn review: each finished turn with the cards it placed, flipped and took (newest first). */
const TurnReview: React.FC<{ history: TurnRecord[] }> = ({ history }) => {
  if (history.length === 0) return <p className="p-6 text-sm text-slate-400">아직 끝난 턴이 없습니다.</p>;
  return (
    <div className="max-h-[70vh] overflow-y-auto p-4 space-y-2">
      <div className="text-[11px] tracking-[0.14em] text-slate-500 mb-1">턴 기록 · 최근 {history.length}턴</div>
      {history
        .slice()
        .reverse()
        .map((r, i) => (
          <div key={`${r.turn}-${i}`} className="flex items-center gap-2 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2">
            <span className={`w-14 shrink-0 text-[11px] font-semibold ${r.player === 0 ? 'text-cyan-200' : 'text-rose-200'}`}>
              {r.turn}턴 · {r.player === 0 ? '나' : 'AI'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {r.played.map((id) => (
                <HwatuCard key={`p${id}`} id={id} className="w-7" />
              ))}
              {r.flip !== null && (
                <>
                  <span className="text-slate-500 text-xs">→</span>
                  <HwatuCard id={r.flip} className="w-7" />
                </>
              )}
            </div>
            <div className="ml-auto flex items-center gap-0.5 min-w-0 overflow-hidden">
              {r.captured.length === 0 ? (
                <span className="text-[11px] text-slate-500">획득 없음</span>
              ) : (
                r.captured.map((id) => <HwatuCard key={`c${id}`} id={id} className="w-4" />)
              )}
            </div>
          </div>
        ))}
    </div>
  );
};

const ResultPanel: React.FC<{
  open: boolean;
  state: GsState;
  aiName: string;
  onClose: () => void;
  onRematch: () => void;
  onExit: () => void;
}> = ({ open, state, aiName, onClose, onRematch, onExit }) => {
  const r = state.result;
  if (!r) return null;
  const outcome = r.kind === 'nagari' ? 'draw' : r.winner === 0 ? 'win' : 'loss';
  const tone =
    outcome === 'win'
      ? { eyebrow: 'Victory', text: 'text-cyan-300', glow: 'rgba(208,173,98,0.35)', title: '승리' }
      : outcome === 'loss'
        ? { eyebrow: 'Defeat', text: 'text-rose-300', glow: 'rgba(189,96,91,0.28)', title: '패배' }
        : { eyebrow: 'Draw', text: 'text-slate-300', glow: 'rgba(191,184,170,0.2)', title: '나가리' };

  const st = r.kind === 'win' ? r.settlement : null;
  const lines: { label: string; value: string }[] = [];
  const mults: string[] = [];
  if (st) {
    const b = st.breakdown;
    if (st.chongtong) lines.push({ label: '총통', value: `${st.chongtong}점` });
    else if (st.triplePpeok) {
      lines.push({ label: '3뻑', value: `${st.triplePpeok}점` });
      if (st.bonus) lines.push({ label: '첫뻑·연뻑 보너스', value: `+${st.bonus}점` });
    } else {
      if (b.gwang) lines.push({ label: `광 ${b.counts.gwang}장${b.hasBi && b.counts.gwang === 3 ? ' (비광 포함)' : ''}`, value: `${b.gwang}점` });
      if (b.godori) lines.push({ label: '고도리', value: `${b.godori}점` });
      if (b.yeol) lines.push({ label: `열끗 ${b.counts.yeol}장`, value: `${b.yeol}점` });
      if (b.hong) lines.push({ label: '홍단', value: '3점' });
      if (b.cheong) lines.push({ label: '청단', value: '3점' });
      if (b.cho) lines.push({ label: '초단', value: '3점' });
      if (b.tti) lines.push({ label: `띠 ${b.counts.tti}장`, value: `${b.tti}점` });
      if (b.pi) lines.push({ label: `피 ${b.counts.pi}장`, value: `${b.pi}점` });
      if (st.goCount) lines.push({ label: `${st.goCount}고 보너스`, value: `+${st.goCount}점` });
      if (st.goMult > 1) mults.push(`${st.goCount}고 ×${st.goMult}`);
      if (st.shakeMult > 1) mults.push(`흔들기·폭탄 ×${st.shakeMult}`);
      if (st.piBak) mults.push('피박 ×2');
      if (st.gwangBak) mults.push('광박 ×2');
      if (st.meongBak) mults.push('멍박 ×2');
      if (st.goBak) mults.push('고박 ×2');
      if (st.bonus) lines.push({ label: '첫뻑·연뻑 보너스', value: `+${st.bonus}점` });
    }
    if (st.stake > 1) mults.push(`나가리 배판 ×${st.stake}`);
  }
  const who = st ? (st.winner === 0 ? '내가' : `${aiName}가`) : '';
  const reason = st
    ? st.chongtong
      ? `${who} 총통으로 바로 났습니다.`
      : st.triplePpeok
        ? `${who} 세 번째 뻑으로 바로 났습니다.`
        : r.kind === 'win' && r.auto
        ? `${who} 마지막 패로 7점을 넘겨 자동 스톱했습니다.`
        : `${who} 스톱을 외쳤습니다.`
    : `더미가 다 떨어질 때까지 아무도 나지 못했습니다. 다음 판은 ×${nextStake(state)} 배판입니다.`;

  return (
    <Dialog open={open} onClose={onClose} label="판 결과" width="max-w-md" closeOnBackdrop={false}>
      <div className="relative px-7 pt-9 pb-5 text-center">
        <div className="absolute inset-x-0 -top-24 h-56 pointer-events-none" style={{ background: `radial-gradient(closest-side, ${tone.glow}, transparent)` }} />
        <div className="relative flex justify-center gap-1.5 mb-4">
          {(st ? [...state.caps[st.winner]].filter((id) => CARDS[id].kind === 'gwang' || CARDS[id].godori).slice(0, 4) : []).map((id, i, a) => (
            <HwatuCard key={id} id={id} className="w-10" style={{ transform: `rotate(${(i - (a.length - 1) / 2) * 7}deg)` }} />
          ))}
          {(!st || ![...state.caps[st.winner]].some((id) => CARDS[id].kind === 'gwang' || CARDS[id].godori)) && (
            <>
              <HwatuCard faceDown className="w-10 -rotate-6" />
              <HwatuCard faceDown className="w-10 rotate-6" />
            </>
          )}
        </div>
        <div className={`relative eyebrow tracking-[0.3em] text-[11px] ${tone.text}`}>{tone.eyebrow}</div>
        <h2 className="relative font-display text-3xl font-bold text-slate-50 mt-1.5">
          {st ? `${st.total}점 ${tone.title}` : tone.title}
        </h2>
        <p className="relative text-sm text-slate-400 mt-1.5">{reason}</p>
      </div>
      {st && (
        <div className="mx-7 rounded-2xl border border-white/[0.06] bg-black/20 px-4 py-3">
          <ul className="space-y-1 text-[13px]">
            {lines.map((l) => (
              <li key={l.label} className="flex justify-between text-slate-300">
                <span>{l.label}</span>
                <span className="tabular-nums text-slate-100">{l.value}</span>
              </li>
            ))}
          </ul>
          {mults.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
              {mults.map((m) => (
                <span key={m} className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-100 text-[11px] font-semibold">
                  {m}
                </span>
              ))}
            </div>
          )}
          <div className="mt-2 pt-2 border-t border-white/[0.06] flex justify-between items-baseline">
            <span className="text-xs text-slate-400">
              {st.chongtong || st.triplePpeok
                ? `총점${st.stake > 1 ? ` (배판 ×${st.stake})` : ''}`
                : `기본 ${st.base}점${st.goCount ? ` + ${st.goCount}고` : ''}${mults.length ? ' × 배수' : ''}${st.bonus ? ' + 보너스' : ''}`}
            </span>
            <span className={`font-display text-2xl font-bold tabular-nums ${tone.text}`}>{st.total}점</span>
          </div>
        </div>
      )}
      <div className="px-7 pt-5 pb-7 space-y-2.5">
        <button
          type="button"
          data-autofocus
          onClick={onRematch}
          className="w-full py-3 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer transition-colors"
        >
          다음 판
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="py-2.5 rounded-full border border-white/[0.1] text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer"
          >
            판 살펴보기
          </button>
          <button
            type="button"
            onClick={onExit}
            className="py-2.5 rounded-full border border-white/[0.1] text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer"
          >
            로비로
          </button>
        </div>
      </div>
    </Dialog>
  );
};
