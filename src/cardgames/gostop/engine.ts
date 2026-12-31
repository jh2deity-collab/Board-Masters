/*
 * 고스톱 (two-player 맞고) engine — pure functions over a serialisable state.
 *
 * Card ids 0–47: month = floor(id / 4) + 1, slot = id % 4.
 * Player 0 = you, player 1 = AI. The pile's top card is pile[0].
 *
 * A turn runs as a small state machine so the UI can animate each step:
 *   play  ──playHand──▶ flip ──flipCard──▶ (chooseFlip ──chooseFlip──▶) collect ──collect──▶ play | goStop | over
 *   goStop ──declareGo──▶ play      goStop ──declareStop──▶ over
 */

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

export type Kind = 'gwang' | 'yeol' | 'tti' | 'pi';
export type TtiSet = 'hong' | 'cheong' | 'cho' | 'plain';

export interface CardInfo {
  id: number;
  month: number;
  slot: number;
  kind: Kind;
  /** 피 value: 1 for 피, 2 for 쌍피; 0 for other kinds (9월 국진 handled separately). */
  piValue: number;
  tti: TtiSet | null;
  /** 고도리 birds (2·4·8월 열끗). */
  godori: boolean;
  /** 12월 비광. */
  bi: boolean;
  /** 9월 국진 (술잔) — counts as 열끗 or 쌍피, whichever scores more. */
  gukjin: boolean;
  /** Short Korean label, e.g. '3월 광'. */
  label: string;
  /** Descriptive name, e.g. '벚꽃 만막 광'. */
  name: string;
}

export const MONTH_NAMES = ['', '송학', '매조', '벚꽃', '흑싸리', '난초', '모란', '홍싸리', '공산', '국진', '단풍', '오동', '비'];

type Def = [Kind, Partial<Pick<CardInfo, 'tti' | 'godori' | 'bi' | 'gukjin' | 'piValue'>>, string];

const DEFS: Def[][] = [
  [], // months are 1-based
  [['gwang', {}, '학과 해'], ['tti', { tti: 'hong' }, '홍단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', { godori: true }, '꾀꼬리'], ['tti', { tti: 'hong' }, '홍단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['gwang', {}, '만막'], ['tti', { tti: 'hong' }, '홍단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', { godori: true }, '두견새'], ['tti', { tti: 'cho' }, '초단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', {}, '팔교'], ['tti', { tti: 'cho' }, '초단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', {}, '나비'], ['tti', { tti: 'cheong' }, '청단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', {}, '멧돼지'], ['tti', { tti: 'cho' }, '초단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['gwang', {}, '보름달'], ['yeol', { godori: true }, '기러기'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', { gukjin: true }, '술잔'], ['tti', { tti: 'cheong' }, '청단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['yeol', {}, '사슴'], ['tti', { tti: 'cheong' }, '청단'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['gwang', {}, '봉황'], ['pi', { piValue: 2 }, '쌍피'], ['pi', {}, '피'], ['pi', {}, '피']],
  [['gwang', { bi: true }, '비광'], ['yeol', {}, '제비'], ['tti', { tti: 'plain' }, '띠'], ['pi', { piValue: 2 }, '쌍피']],
];

const KIND_LABEL: Record<Kind, string> = { gwang: '광', yeol: '열끗', tti: '띠', pi: '피' };

export const CARDS: readonly CardInfo[] = (() => {
  const out: CardInfo[] = [];
  for (let m = 1; m <= 12; m++) {
    DEFS[m].forEach(([kind, extra, nm], slot) => {
      const piValue = kind === 'pi' ? (extra.piValue ?? 1) : 0;
      const gukjin = !!extra.gukjin;
      let label = `${m}월 ${KIND_LABEL[kind]}`;
      if (gukjin) label = `${m}월 국진`;
      else if (piValue === 2) label = `${m}월 쌍피`;
      else if (extra.bi) label = `${m}월 비광`;
      else if (kind === 'tti' && extra.tti && extra.tti !== 'plain')
        label = `${m}월 ${extra.tti === 'hong' ? '홍단' : extra.tti === 'cheong' ? '청단' : '초단'}`;
      out.push({
        id: (m - 1) * 4 + slot,
        month: m,
        slot,
        kind,
        piValue,
        tti: kind === 'tti' ? (extra.tti ?? 'plain') : null,
        godori: !!extra.godori,
        bi: !!extra.bi,
        gukjin,
        label,
        name: `${MONTH_NAMES[m]} ${nm}`,
      });
    });
  }
  return out;
})();

export const monthOf = (id: number) => Math.floor(id / 4) + 1;
export const card = (id: number) => CARDS[id];

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

export interface ScoreBreakdown {
  gwang: number;
  yeol: number;
  tti: number;
  pi: number;
  godori: number;
  hong: number;
  cheong: number;
  cho: number;
  /** Sum of all of the above (before 고 bonus and multipliers). */
  base: number;
  counts: { gwang: number; yeol: number; tti: number; pi: number };
  /** How 9월 국진 was counted (only meaningful when owned). */
  gukjinAsPi: boolean;
  hasBi: boolean;
}

function scoreWith(ids: readonly number[], gukjinAsPi: boolean): ScoreBreakdown {
  let gwang = 0;
  let hasBi = false;
  let yeol = 0;
  let birds = 0;
  let tti = 0;
  let pi = 0;
  const sets = { hong: 0, cheong: 0, cho: 0 };
  for (const id of ids) {
    const c = CARDS[id];
    if (c.kind === 'gwang') {
      gwang++;
      if (c.bi) hasBi = true;
    } else if (c.kind === 'yeol') {
      if (c.gukjin && gukjinAsPi) pi += 2;
      else yeol++;
      if (c.godori) birds++;
    } else if (c.kind === 'tti') {
      tti++;
      if (c.tti === 'hong' || c.tti === 'cheong' || c.tti === 'cho') sets[c.tti]++;
    } else pi += c.piValue;
  }
  const g = gwang === 5 ? 15 : gwang === 4 ? 4 : gwang === 3 ? (hasBi ? 2 : 3) : 0;
  const y = yeol >= 5 ? yeol - 4 : 0;
  const t = tti >= 5 ? tti - 4 : 0;
  const p = pi >= 10 ? pi - 9 : 0;
  const godori = birds === 3 ? 5 : 0;
  const hong = sets.hong === 3 ? 3 : 0;
  const cheong = sets.cheong === 3 ? 3 : 0;
  const cho = sets.cho === 3 ? 3 : 0;
  return {
    gwang: g,
    yeol: y,
    tti: t,
    pi: p,
    godori,
    hong,
    cheong,
    cho,
    base: g + y + t + p + godori + hong + cheong + cho,
    counts: { gwang, yeol, tti, pi },
    gukjinAsPi,
    hasBi,
  };
}

/** Best score for a pile of captured cards (국진 counted the more valuable way; ties → 쌍피). */
/**
 * Score a pile. gukjinPi: true = the holder chose 피 (쌍피), false = 멍 (열끗), null/undefined = the better of the two.
 */
export function scoreCaptures(ids: readonly number[], gukjinPi?: boolean | null): ScoreBreakdown {
  if (gukjinPi === true) return scoreWith(ids, true);
  if (gukjinPi === false) return scoreWith(ids, false);
  const asPi = scoreWith(ids, true);
  if (!ids.includes(GUKJIN)) return asPi;
  const asYeol = scoreWith(ids, false);
  if (asYeol.base !== asPi.base) return asYeol.base > asPi.base ? asYeol : asPi;
  return asPi.pi > 0 ? asPi : asYeol;
}

export const GUKJIN = 32; // 9월 열끗 (술잔)

/** 피 value for the loser's 피박 check: 국진 counts as 쌍피 unless locked as 멍 (false). */
export function piValueForBak(ids: readonly number[], gukjinPi?: boolean | null): number {
  return scoreWith(ids, gukjinPi !== false).counts.pi;
}

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

export type Player = 0 | 1;
export type Phase = 'play' | 'flip' | 'chooseFlip' | 'collect' | 'goStop' | 'over';

export type GsEventType =
  | 'ppeok'
  | 'jjok'
  | 'ttadak'
  | 'sseul'
  | 'bomb'
  | 'shake'
  | 'ppeokTake'
  | 'jaPpeok'
  | 'go'
  | 'steal'
  | 'chongtong'
  /** 뻑 on the player's very first turn (bonus points). */
  | 'firstPpeok'
  /** 뻑 on two of the player's turns in a row (bonus points). */
  | 'chainPpeok'
  /** Third 뻑 of the game — wins on the spot. */
  | 'triplePpeok';

export interface GsEvent {
  type: GsEventType;
  player: Player;
  month?: number;
  count?: number;
}

export interface Pending {
  /** The hand card played (null for a 폭탄 dummy turn). */
  hand: number | null;
  /** All cards laid down from the hand this turn (3 for a 폭탄, else [hand]). */
  laid: number[];
  handMonth: number;
  /** Floor cards of handMonth before the play. */
  k: number;
  handTarget: number | null;
  flip: number | null;
  flipChoices: number[];
  captures: number[];
  steals: number;
  events: GsEvent[];
}

export interface Settlement {
  winner: Player;
  base: number;
  goCount: number;
  goMult: number;
  shakeMult: number;
  piBak: boolean;
  gwangBak: boolean;
  meongBak: boolean;
  goBak: boolean;
  total: number;
  breakdown: ScoreBreakdown;
  /** 첫뻑 · 연뻑 bonus points the winner earned (added after the multipliers). */
  bonus: number;
  /** 나가리 배판 multiplier carried in from drawn games (1, 2, 4, 8). */
  stake: number;
  chongtong?: number;
  /** Set when the game ended on a third 뻑. */
  triplePpeok?: number;
}

export type GsResult =
  | { kind: 'win'; winner: Player; settlement: Settlement; auto: boolean }
  | { kind: 'nagari' };

export interface LogEntry {
  n: number;
  p: Player;
  text: string;
}

/** What one finished turn did: the cards placed, the flipped card and what the mover took. */
export interface TurnRecord {
  turn: number;
  player: Player;
  played: number[];
  flip: number | null;
  captured: number[];
}

export const HISTORY_LIMIT = 200;

export interface GsState {
  v: 2;
  gid: string;
  hands: [number[], number[]];
  floor: number[];
  pile: number[];
  caps: [number[], number[]];
  turn: Player;
  leader: Player;
  phase: Phase;
  turnNo: number;
  goCount: [number, number];
  /** Base score at the last 고 (must be beaten to decide again). */
  goScore: [number, number];
  /** 흔들기 + 폭탄 count (each ×2 on that player's win). */
  shakes: [number, number];
  /** Flip-only turns earned by a 폭탄. */
  dummies: [number, number];
  ppeokCount: [number, number];
  /** Indexed by month (1–12): who made the 뻑 stack now on the floor, -1 = none. */
  ppeokOwner: number[];
  /** Turns each player has completed (첫뻑 needs the first one). */
  turnsPlayed: [number, number];
  /** Consecutive own turns that ended in a 뻑 (연뻑 at 2). */
  ppeokStreak: [number, number];
  /** 첫뻑 · 연뻑 bonus points earned so far (paid to the winner of the game). */
  bonus: [number, number];
  /** Score multiplier for this game: ×2 after a 나가리, ×4 after two in a row (max ×8). */
  stake: number;
  pending: Pending | null;
  log: LogEntry[];
  /** Events from the most recently finished step, for banners. */
  events: GsEvent[];
  eventSeq: number;
  result: GsResult | null;
  /** Cards placed (hand card, or the three of a bomb) and the flipped card in the last finished turn. */
  lastPlayed?: number[];
  /** One record per finished turn (newest last), for the turn review. */
  history?: TurnRecord[];
  /**
   * After 고, a player who loses 피 must win back to the count they had before the loss and add at least one
   * more 피 before they can win. 0 = no requirement.
   */
  piLock?: [number, number];
  /** 9월 국진 as chosen by its holder: true = 피 (쌍피, can be taken), false = 멍 (열끗), null = the better reading. */
  gukjinPi?: boolean | null;
}

export type HandAction =
  | { type: 'play'; card: number; target?: number; shake?: boolean }
  | { type: 'bomb'; month: number }
  | { type: 'dummy' };

export const WIN_THRESHOLD = 7;
export const CHONGTONG_POINTS = 10;
export const FIRST_PPEOK_BONUS = 3;
export const CHAIN_PPEOK_BONUS = 5;
export const TRIPLE_PPEOK_POINTS = 10;
export const MAX_STAKE = 8;

/** Stake for the game after `s` ends: a 나가리 doubles it (up to ×8), a win resets it. */
export function nextStake(s: GsState): number {
  if (s.result?.kind === 'nagari') return Math.min(MAX_STAKE, (s.stake || 1) * 2);
  return 1;
}

/** Fisher–Yates shuffle (new array). */
export function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Deterministic PRNG for tests and simulations. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const byMonth = (ids: readonly number[], m: number) => ids.filter((id) => monthOf(id) === m);
const monthCounts = (ids: readonly number[]) => {
  const c = new Array(13).fill(0);
  for (const id of ids) c[monthOf(id)]++;
  return c as number[];
};

function clone(s: GsState): GsState {
  return {
    ...s,
    hands: [s.hands[0].slice(), s.hands[1].slice()],
    floor: s.floor.slice(),
    pile: s.pile.slice(),
    caps: [s.caps[0].slice(), s.caps[1].slice()],
    goCount: [s.goCount[0], s.goCount[1]],
    goScore: [s.goScore[0], s.goScore[1]],
    shakes: [s.shakes[0], s.shakes[1]],
    dummies: [s.dummies[0], s.dummies[1]],
    ppeokCount: [s.ppeokCount[0], s.ppeokCount[1]],
    ppeokOwner: s.ppeokOwner.slice(),
    turnsPlayed: [s.turnsPlayed[0], s.turnsPlayed[1]],
    ppeokStreak: [s.ppeokStreak[0], s.ppeokStreak[1]],
    bonus: [s.bonus[0], s.bonus[1]],
    piLock: s.piLock ? [s.piLock[0], s.piLock[1]] : [0, 0],
    pending: s.pending
      ? {
          ...s.pending,
          laid: s.pending.laid.slice(),
          flipChoices: s.pending.flipChoices.slice(),
          captures: s.pending.captures.slice(),
          events: s.pending.events.slice(),
        }
      : null,
    log: s.log,
    events: s.events,
  };
}

const sortHand = (ids: number[]) => ids.sort((a, b) => a - b);

/** Shuffle and deal (10 · 10 · 8 floor · 20 pile). Redeals if 4 of a month land on the floor. */
export function createGame(rand: () => number = Math.random, leader: Player = 0, stake = 1): GsState {
  let deck: number[];
  let floor: number[];
  for (;;) {
    deck = shuffled(
      Array.from({ length: 48 }, (_, i) => i),
      rand,
    );
    floor = deck.slice(20, 28);
    if (!monthCounts(floor).some((n) => n === 4)) break;
  }
  const hands: [number[], number[]] = [sortHand(deck.slice(0, 10)), sortHand(deck.slice(10, 20))];
  const s: GsState = {
    v: 2,
    gid: `${Date.now().toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`,
    hands,
    floor,
    pile: deck.slice(28),
    caps: [[], []],
    turn: leader,
    leader,
    phase: 'play',
    turnNo: 1,
    goCount: [0, 0],
    goScore: [0, 0],
    shakes: [0, 0],
    dummies: [0, 0],
    ppeokCount: [0, 0],
    ppeokOwner: new Array(13).fill(-1),
    turnsPlayed: [0, 0],
    ppeokStreak: [0, 0],
    bonus: [0, 0],
    stake: [1, 2, 4, 8].includes(stake) ? stake : 1,
    pending: null,
    log: [],
    events: [],
    eventSeq: 0,
    result: null,
    lastPlayed: [],
    history: [],
    piLock: [0, 0],
  };
  // 총통: four of a month in an opening hand wins on the spot.
  for (const p of [leader, (1 - leader) as Player]) {
    const counts = monthCounts(hands[p]);
    const m = counts.findIndex((n) => n === 4);
    if (m > 0) {
      s.phase = 'over';
      s.events = [{ type: 'chongtong', player: p, month: m }];
      s.eventSeq = 1;
      s.log = [{ n: 0, p, text: `총통 (${m}월 4장)` }];
      s.result = { kind: 'win', winner: p, auto: true, settlement: chongtongSettlement(s, p) };
      break;
    }
  }
  return s;
}

function chongtongSettlement(s: GsState, p: Player): Settlement {
  return {
    winner: p,
    base: CHONGTONG_POINTS,
    goCount: 0,
    goMult: 1,
    shakeMult: 1,
    piBak: false,
    gwangBak: false,
    meongBak: false,
    goBak: false,
    total: CHONGTONG_POINTS * s.stake,
    breakdown: scoreCaptures(s.caps[p], s.gukjinPi),
    bonus: 0,
    stake: s.stake,
    chongtong: CHONGTONG_POINTS,
  };
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** Floor cards of a month that a played card of that month would match. */
export function floorMatches(s: GsState, m: number): number[] {
  return byMonth(s.floor, m);
}

/**
 * Two cards that score exactly the same: both 피 of the same value (피 with 피, 쌍피 with 쌍피).
 * Floor matches always share a month, so for these cards which one is taken makes no difference.
 */
export function interchangeable(a: number, b: number): boolean {
  const x = CARDS[a];
  const y = CARDS[b];
  return x.kind === 'pi' && y.kind === 'pi' && x.piValue === y.piValue;
}

/** Every legal action for the player to move (phase 'play'). Shake variants are listed separately. */
export function handActions(s: GsState): HandAction[] {
  if (s.phase !== 'play') return [];
  const p = s.turn;
  const hand = s.hands[p];
  const hc = monthCounts(hand);
  const fc = monthCounts(s.floor);
  const out: HandAction[] = [];
  const bombed = new Set<number>();
  for (const id of hand) {
    const m = monthOf(id);
    if (fc[m] === 2) {
      const targets = byMonth(s.floor, m);
      // Interchangeable 피: one target is enough, the other would score identically
      const picks = interchangeable(targets[0], targets[1]) ? targets.slice(0, 1) : targets;
      for (const t of picks) out.push({ type: 'play', card: id, target: t });
    } else if (fc[m] === 0 && hc[m] === 3) {
      out.push({ type: 'play', card: id, shake: true });
      out.push({ type: 'play', card: id, shake: false });
    } else out.push({ type: 'play', card: id });
    if (hc[m] === 3 && fc[m] === 1 && !bombed.has(m)) {
      bombed.add(m);
      out.push({ type: 'bomb', month: m });
    }
  }
  if (s.dummies[p] > 0) out.push({ type: 'dummy' });
  return out;
}

export function canBomb(s: GsState, m: number): boolean {
  const p = s.turn;
  return byMonth(s.hands[p], m).length === 3 && byMonth(s.floor, m).length === 1;
}

export function canShake(s: GsState, m: number): boolean {
  const p = s.turn;
  return byMonth(s.hands[p], m).length === 3 && byMonth(s.floor, m).length === 0;
}

function addLog(s: GsState, text: string) {
  s.log = [...s.log, { n: s.turnNo, p: s.turn, text }].slice(-60);
}

/** Lay a card (or a 폭탄 / dummy) from the hand. Returns a state in phase 'flip'. */
export function playHand(state: GsState, action: HandAction): GsState {
  if (state.phase !== 'play') throw new Error('not in play phase');
  const s = clone(state);
  const p = s.turn;
  const hand = s.hands[p];
  const events: GsEvent[] = [];
  if (action.type === 'dummy') {
    if (s.dummies[p] <= 0) throw new Error('no dummy turns');
    s.dummies[p]--;
    s.pending = { hand: null, laid: [], handMonth: 0, k: 0, handTarget: null, flip: null, flipChoices: [], captures: [], steals: 0, events };
  } else if (action.type === 'bomb') {
    const m = action.month;
    if (!canBomb(s, m)) throw new Error('bomb not possible');
    const laid = byMonth(hand, m);
    s.hands[p] = hand.filter((id) => monthOf(id) !== m);
    s.floor.push(...laid);
    s.shakes[p]++;
    s.dummies[p] += 2;
    events.push({ type: 'bomb', player: p, month: m });
    s.pending = { hand: laid[0], laid, handMonth: m, k: 1, handTarget: null, flip: null, flipChoices: [], captures: [], steals: 0, events };
  } else {
    const id = action.card;
    if (!hand.includes(id)) throw new Error('card not in hand');
    const m = monthOf(id);
    const matches = byMonth(s.floor, m);
    let target: number | null = null;
    if (matches.length === 2) {
      // Interchangeable 피 need no choice: a missing target means the first one
      const pick = action.target ?? (interchangeable(matches[0], matches[1]) ? matches[0] : undefined);
      if (pick === undefined || !matches.includes(pick)) throw new Error('choose a target');
      target = pick;
    }
    if (action.shake) {
      if (!canShake(s, m)) throw new Error('shake not possible');
      s.shakes[p]++;
      events.push({ type: 'shake', player: p, month: m });
    }
    s.hands[p] = hand.filter((c) => c !== id);
    s.floor.push(id);
    s.pending = { hand: id, laid: [id], handMonth: m, k: matches.length, handTarget: target, flip: null, flipChoices: [], captures: [], steals: 0, events };
  }
  s.phase = 'flip';
  return s;
}

/** Capture of a three-card stack: takes the 뻑 back (steals 피). */
function takeStack(s: GsState, m: number, pend: Pending) {
  const owner = s.ppeokOwner[m];
  if (owner === -1) return;
  const p = s.turn;
  if (owner === p) {
    pend.steals += 2;
    pend.events.push({ type: 'jaPpeok', player: p, month: m });
  } else {
    pend.steals += 1;
    pend.events.push({ type: 'ppeokTake', player: p, month: m });
  }
  s.ppeokOwner[m] = -1;
}

/**
 * Turn over the pile's top card and resolve the turn.
 * `forcedTop` (AI simulations only) makes that card the flipped one.
 */
export function flipCard(state: GsState, forcedTop?: number): GsState {
  if (state.phase !== 'flip' || !state.pending) throw new Error('not in flip phase');
  const s = clone(state);
  const p = s.turn;
  const pend = s.pending!;
  if (forcedTop !== undefined) {
    s.pile = [forcedTop, ...s.pile.filter((id) => id !== forcedTop)];
    const o = 1 - p;
    s.hands[o] = s.hands[o].filter((id) => id !== forcedTop);
  }
  const F = s.pile.shift();
  if (F === undefined) throw new Error('pile is empty');
  s.floor.push(F);
  pend.flip = F;
  const f = monthOf(F);
  const m = pend.handMonth;
  const H = pend.hand;

  const take = (ids: number[]) => pend.captures.push(...ids.filter((id) => !pend.captures.includes(id)));

  if (pend.laid.length === 3) {
    // 폭탄: three from hand + the one on the floor
    take(byMonth(s.floor, m));
    pend.steals += 1;
    takeStack(s, m, pend);
  } else if (H !== null && f === m) {
    if (pend.k === 0) {
      take([H, F]);
      pend.steals += 1;
      pend.events.push({ type: 'jjok', player: p, month: m });
    } else if (pend.k === 1) {
      if (s.pile.length === 0) {
        // 마지막 순서(더미의 마지막 패를 뒤집는 차례)에는 뻑이 없으며, 낸 패와 원래 바닥 패 2장을 가져간다.
        take(byMonth(s.floor, m).filter((id) => id !== F));
      } else {
        s.ppeokOwner[m] = p;
        s.ppeokCount[p]++;
        pend.events.push({ type: 'ppeok', player: p, month: m });
      }
    } else {
      take(byMonth(s.floor, m));
      pend.steals += 1;
      pend.events.push({ type: 'ttadak', player: p, month: m });
    }
    s.pending = pend;
    s.phase = 'collect';
    return s;
  } else if (H !== null) {
    if (pend.k === 1) take(byMonth(s.floor, m));
    else if (pend.k === 2) take([H, pend.handTarget!]);
    else if (pend.k === 3) {
      take(byMonth(s.floor, m));
      takeStack(s, m, pend);
    }
  }

  // Resolve the flipped card on its own (its month differs from the played card's here).
  const others = byMonth(s.floor, f).filter((id) => id !== F && !pend.captures.includes(id));
  if (others.length === 1) take([F, others[0]]);
  else if (others.length === 2 && interchangeable(others[0], others[1])) take([F, others[0]]);
  else if (others.length === 2) {
    pend.flipChoices = others;
    s.pending = pend;
    s.phase = 'chooseFlip';
    return s;
  } else if (others.length === 3) {
    take([F, ...others]);
    takeStack(s, f, pend);
  }
  s.pending = pend;
  s.phase = 'collect';
  return s;
}

/** Pick which of two floor cards the flipped card takes. */
export function chooseFlip(state: GsState, target: number): GsState {
  if (state.phase !== 'chooseFlip' || !state.pending) throw new Error('not choosing');
  if (!state.pending.flipChoices.includes(target)) throw new Error('bad choice');
  const s = clone(state);
  const pend = s.pending!;
  pend.captures.push(pend.flip!, target);
  pend.flipChoices = [];
  s.phase = 'collect';
  return s;
}

/** Take one 피 from `from` (single 피 first, then 쌍피). Returns the card or null. */
/** 피 value of the captured cards (국진 excluded: it is not a plain 피 for this rule). */
export function piCount(ids: readonly number[], gukjinPi?: boolean | null): number {
  return ids.reduce((sum, id) => {
    if (id === GUKJIN) return gukjinPi === true ? sum + 2 : sum;
    return CARDS[id].kind === 'pi' ? sum + CARDS[id].piValue : sum;
  }, 0);
}

/** May the player win now? Only if the 피 they lost after 고 has been won back plus one. */
export function winAllowed(s: GsState, p: Player): boolean {
  const lock = s.piLock?.[p] ?? 0;
  return lock === 0 || piCount(s.caps[p], s.gukjinPi) >= lock;
}

function isDoublePi(s: GsState, id: number): boolean {
  return (CARDS[id].kind === 'pi' && CARDS[id].piValue === 2) || (id === GUKJIN && s.gukjinPi === true);
}

function isSinglePi(id: number): boolean {
  return CARDS[id].kind === 'pi' && CARDS[id].piValue === 1;
}

/**
 * Steal `amount` 피 worth of cards from `from` to `to`.
 * When 2+ 피 are owed (e.g. 자뻑 2피), one 쌍피 (12월 비, 11월 똥/오동, or 피로 선택한 9월 구 멍)
 * is recognised as 2피. Returns the 피 amount fulfilled for event reporting.
 */
function stealPiAmount(s: GsState, from: Player, to: Player, amount: number): number {
  if (amount <= 0) return 0;
  const takeable = (id: number) => isSinglePi(id) || isDoublePi(s, id);
  if (!s.caps[from].some(takeable)) return 0;

  // a player who has called 고 must win back the 피 lost here, plus one more
  if (s.goCount[from] > 0) {
    const need = piCount(s.caps[from], s.gukjinPi) + 1;
    const lock = s.piLock ?? [0, 0];
    lock[from] = Math.max(lock[from], need);
    s.piLock = lock;
  }

  let rem = amount;
  let stolen = 0;
  const transfer = (id: number) => {
    s.caps[from] = s.caps[from].filter((c) => c !== id);
    s.caps[to].push(id);
  };

  while (rem >= 2) {
    const dbl = s.caps[from].find((id) => isDoublePi(s, id));
    if (dbl !== undefined) {
      transfer(dbl);
      rem -= 2;
      stolen += 2;
      continue;
    }
    const sgl = s.caps[from].find(isSinglePi);
    if (sgl !== undefined) {
      transfer(sgl);
      rem -= 1;
      stolen += 1;
      continue;
    }
    break;
  }

  if (rem === 1) {
    const sgl = s.caps[from].find(isSinglePi);
    if (sgl !== undefined) {
      transfer(sgl);
      stolen += 1;
    } else {
      const dbl = s.caps[from].find((id) => isDoublePi(s, id));
      if (dbl !== undefined) {
        transfer(dbl);
        stolen += 1;
      }
    }
  }
  return stolen;
}

/** Move the captured cards, apply 쓸 and 피 steals, then check 고/스톱. */
export function collect(state: GsState): GsState {
  if (state.phase !== 'collect' || !state.pending) throw new Error('not collecting');
  const s = clone(state);
  const p = s.turn;
  const o = (1 - p) as Player;
  const pend = s.pending!;
  s.floor = s.floor.filter((id) => !pend.captures.includes(id));
  s.caps[p].push(...pend.captures);
  // a 뻑 marker only survives while its stack is still on the floor
  for (let m = 1; m <= 12; m++) if (s.ppeokOwner[m] !== -1 && byMonth(s.floor, m).length === 0) s.ppeokOwner[m] = -1;

  if (s.floor.length === 0 && pend.captures.length > 0 && s.pile.length > 0) {
    pend.steals += 1;
    pend.events.push({ type: 'sseul', player: p });
  }
  const stolen = stealPiAmount(s, o, p, pend.steals);
  if (stolen > 0) pend.events.push({ type: 'steal', player: p, count: stolen });

  // 첫뻑 · 연뻑 · 3뻑
  if (pend.events.some((e) => e.type === 'ppeok')) {
    if (s.turnsPlayed[p] === 0) {
      s.bonus[p] += FIRST_PPEOK_BONUS;
      pend.events.push({ type: 'firstPpeok', player: p, count: FIRST_PPEOK_BONUS });
    }
    s.ppeokStreak[p]++;
    if (s.ppeokStreak[p] === 2 && s.ppeokCount[p] < 3) {
      s.bonus[p] += CHAIN_PPEOK_BONUS;
      pend.events.push({ type: 'chainPpeok', player: p, count: CHAIN_PPEOK_BONUS });
    }
    if (s.ppeokCount[p] >= 3) pend.events.push({ type: 'triplePpeok', player: p, count: TRIPLE_PPEOK_POINTS });
  } else s.ppeokStreak[p] = 0;
  s.turnsPlayed[p]++;

  // log line
  const parts: string[] = [];
  if (pend.laid.length === 3) parts.push(`${pend.handMonth}월 폭탄`);
  else if (pend.hand !== null) parts.push(`${CARDS[pend.hand].label} 냄`);
  else parts.push('패 넘김');
  if (pend.flip !== null) parts.push(`${CARDS[pend.flip].label} 뒤집음`);
  parts.push(pend.captures.length ? `${pend.captures.length}장 획득` : '획득 없음');
  const evNames = pend.events.map(eventLabel).filter(Boolean);
  addLog(s, parts.join(' · ') + (evNames.length ? ` — ${evNames.join(', ')}` : ''));

  s.lastPlayed = [...pend.laid, ...(pend.flip !== null ? [pend.flip] : [])];
  const record: TurnRecord = { turn: s.turnNo, player: p, played: pend.laid.slice(), flip: pend.flip, captured: pend.captures.slice() };
  s.history = [...(s.history ?? []), record].slice(-HISTORY_LIMIT);
  s.events = pend.events;
  s.eventSeq++;
  s.pending = null;

  if (s.ppeokCount[p] >= 3) {
    s.phase = 'over';
    s.result = { kind: 'win', winner: p, auto: true, settlement: triplePpeokSettlement(s, p) };
    addLog(s, `3뻑 · ${s.result.settlement.total}점`);
    return s;
  }

  // a locked 피 requirement is cleared once the player has won the 피 back
  for (const x of [0, 1] as Player[]) {
    if (s.piLock && s.piLock[x] > 0 && piCount(s.caps[x], s.gukjinPi) >= s.piLock[x]) {
      s.piLock = [s.piLock[0], s.piLock[1]];
      s.piLock[x] = 0;
    }
  }
  const base = scoreCaptures(s.caps[p], s.gukjinPi).base;
  // The mover has played their last card (no flip-only turns left). Reaching 7 points ends the round
  // with an automatic stop; below 7 the round goes on while the opponent still holds cards.
  const moverOut = s.hands[p].length === 0 && s.dummies[p] === 0;
  if (moverOut && base >= WIN_THRESHOLD && winAllowed(s, p)) return finish(s, p, true);
  const eligible = base >= WIN_THRESHOLD && base > s.goScore[p] && winAllowed(s, p);
  // 7+ points with cards left in the deck: the player may 고 or 스톱. When the deck runs out without a
  // stop, nobody wins and the round is 나가리 (handled below).
  if (eligible && s.pile.length > 0) {
    s.phase = 'goStop';
    return s;
  }
  if (s.pile.length === 0) {
    s.phase = 'over';
    s.result = { kind: 'nagari' };
    addLog(s, '나가리');
    return s;
  }
  const oOut = s.hands[o].length === 0 && s.dummies[o] === 0;
  if (moverOut && oOut) {
    s.phase = 'over';
    s.result = { kind: 'nagari' };
    addLog(s, '모든 패 소진 · 나가리');
    return s;
  }
  // a player with no cards left is skipped: the other keeps playing
  s.turn = oOut ? p : o;
  s.turnNo++;
  s.phase = 'play';
  return s;
}

/** Whether the current turn holder may lock 9월 국진(구 멍) to `pi` right now. */
export function canSetGukjinPi(state: GsState, pi: boolean): boolean {
  if (state.gukjinPi === true || state.gukjinPi === false) return false;
  if (state.phase !== 'play' && state.phase !== 'goStop') return false;
  const holder = state.caps.findIndex((c) => c.includes(GUKJIN));
  if (holder === -1 || holder !== state.turn) return false;
  if (state.phase === 'goStop') {
    const base = scoreCaptures(state.caps[holder], pi).base;
    if (base < WIN_THRESHOLD || base <= state.goScore[holder] || !winAllowed({ ...state, gukjinPi: pi }, holder as Player)) {
      return false;
    }
  }
  return true;
}

/**
 * The holder of 9월 국진(구 멍) locks its role for the round:
 *   true  = 피 (쌍피, the opponent may steal it and 1 card counts as 2피 on 자뻑)
 *   false = 멍 (열끗, cannot be stolen)
 * Once chosen in a round, it cannot be changed.
 */
export function setGukjinPi(state: GsState, pi: boolean): GsState {
  if (state.gukjinPi === true || state.gukjinPi === false) throw new Error('the 국진 choice cannot be changed once made');
  if (state.phase !== 'play' && state.phase !== 'goStop') throw new Error('the 국진 choice is made on your turn');
  const holder = state.caps.findIndex((c) => c.includes(GUKJIN));
  if (holder === -1 || holder !== state.turn) throw new Error('only the holder of 9월 국진 can choose');
  if (state.phase === 'goStop') {
    const base = scoreCaptures(state.caps[holder], pi).base;
    if (base < WIN_THRESHOLD || base <= state.goScore[holder] || !winAllowed({ ...state, gukjinPi: pi }, holder as Player)) {
      throw new Error('cannot choose option below go/stop threshold during goStop');
    }
  }
  const s = clone(state);
  s.gukjinPi = pi;
  addLog(s, `9월 구 멍 → ${pi ? '피(쌍피)' : '멍(열끗)'} 선택`);
  return s;
}

export function declareGo(state: GsState): GsState {
  if (state.phase !== 'goStop') throw new Error('not deciding');
  const s = clone(state);
  const p = s.turn;
  s.goCount[p]++;
  s.goScore[p] = scoreCaptures(s.caps[p], s.gukjinPi).base;
  s.events = [{ type: 'go', player: p, count: s.goCount[p] }];
  s.eventSeq++;
  addLog(s, `${s.goCount[p]}고`);
  s.turn = (1 - p) as Player;
  s.turnNo++;
  s.phase = 'play';
  return s;
}

export function declareStop(state: GsState): GsState {
  if (state.phase !== 'goStop') throw new Error('not deciding');
  const s = clone(state);
  return finish(s, s.turn, false);
}

function finish(s: GsState, p: Player, auto: boolean): GsState {
  s.phase = 'over';
  s.result = { kind: 'win', winner: p, auto, settlement: settle(s, p) };
  addLog(s, `${auto ? '자동 ' : ''}스톱 · ${s.result.settlement.total}점`);
  return s;
}

function triplePpeokSettlement(s: GsState, p: Player): Settlement {
  return {
    winner: p,
    base: TRIPLE_PPEOK_POINTS,
    goCount: 0,
    goMult: 1,
    shakeMult: 1,
    piBak: false,
    gwangBak: false,
    meongBak: false,
    goBak: false,
    total: (TRIPLE_PPEOK_POINTS + s.bonus[p]) * s.stake,
    breakdown: scoreCaptures(s.caps[p], s.gukjinPi),
    bonus: s.bonus[p],
    stake: s.stake,
    triplePpeok: TRIPLE_PPEOK_POINTS,
  };
}

/** Final points for `winner` stopping now. */
export function settle(s: GsState, winner: Player): Settlement {
  const loser = (1 - winner) as Player;
  const w = scoreCaptures(s.caps[winner], s.gukjinPi);
  const l = scoreCaptures(s.caps[loser], s.gukjinPi);
  const goCount = s.goCount[winner];
  const goMult = goCount >= 3 ? 2 ** (goCount - 2) : 1;
  const shakeMult = 2 ** s.shakes[winner];
  const loserPi = piValueForBak(s.caps[loser], s.gukjinPi);
  // 피박: the loser holds fewer than 7 피 (7 or more is exempt)
  const piBak = w.pi > 0 && loserPi <= 6;
  const gwangBak = w.gwang > 0 && l.counts.gwang === 0;
  const meongBak = w.counts.yeol >= 7;
  const goBak = s.goCount[loser] > 0;
  const bonus = s.bonus[winner];
  const stake = s.stake;
  const core =
    (w.base + goCount) * goMult * shakeMult * (piBak ? 2 : 1) * (gwangBak ? 2 : 1) * (meongBak ? 2 : 1) * (goBak ? 2 : 1);
  const total = (core + bonus) * stake;
  return { winner, base: w.base, goCount, goMult, shakeMult, piBak, gwangBak, meongBak, goBak, total, breakdown: w, bonus, stake };
}

export function eventLabel(e: GsEvent): string {
  switch (e.type) {
    case 'ppeok':
      return '뻑';
    case 'jjok':
      return '쪽';
    case 'ttadak':
      return '따닥';
    case 'sseul':
      return '쓸';
    case 'bomb':
      return '폭탄';
    case 'shake':
      return '흔들기';
    case 'ppeokTake':
      return '뻑 먹기';
    case 'jaPpeok':
      return '자뻑';
    case 'go':
      return `${e.count ?? 1}고`;
    case 'steal':
      return `피 ${e.count ?? 1}장 뺏기`;
    case 'chongtong':
      return '총통';
    case 'firstPpeok':
      return '첫뻑';
    case 'chainPpeok':
      return '연뻑';
    case 'triplePpeok':
      return '3뻑';
  }
}

/** Cards a player cannot see: the opponent's hand and the pile. */
export function unknownFor(s: GsState, p: Player): number[] {
  const seen = new Set<number>([...s.hands[p], ...s.floor, ...s.caps[0], ...s.caps[1]]);
  if (s.pending) for (const id of s.pending.laid) seen.add(id);
  const out: number[] = [];
  for (let i = 0; i < 48; i++) if (!seen.has(i)) out.push(i);
  return out;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

const isIntArr = (x: unknown, max = 48): x is number[] =>
  Array.isArray(x) && x.length <= max && x.every((n) => Number.isInteger(n) && n >= 0 && n < 48);
const isPair = (x: unknown): x is [number, number] =>
  Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0 && n < 100);

/** Validate a saved state: shape and that all 48 cards appear exactly once. Stable phases only. */
export function isValidState(x: unknown): x is GsState {
  if (!x || typeof x !== 'object') return false;
  const s = x as Partial<GsState>;
  if (s.v !== 2 || typeof s.gid !== 'string') return false;
  if (s.phase !== 'play' && s.phase !== 'goStop') return false;
  if (s.pending !== null || s.result !== null) return false;
  if (s.turn !== 0 && s.turn !== 1) return false;
  if (s.leader !== 0 && s.leader !== 1) return false;
  if (!Array.isArray(s.hands) || s.hands.length !== 2 || !s.hands.every((h) => isIntArr(h, 10))) return false;
  if (!Array.isArray(s.caps) || s.caps.length !== 2 || !s.caps.every((h) => isIntArr(h))) return false;
  if (!isIntArr(s.floor) || !isIntArr(s.pile, 20)) return false;
  for (const k of ['goCount', 'goScore', 'shakes', 'dummies', 'ppeokCount', 'turnsPlayed', 'ppeokStreak', 'bonus'] as const)
    if (!isPair(s[k])) return false;
  if (!(s.ppeokCount as number[]).every((n) => n < 3)) return false;
  if (typeof s.stake !== 'number' || ![1, 2, 4, 8].includes(s.stake)) return false;
  if (!Array.isArray(s.ppeokOwner) || s.ppeokOwner.length !== 13 || !s.ppeokOwner.every((n) => n === -1 || n === 0 || n === 1))
    return false;
  if (!Number.isInteger(s.turnNo) || !Number.isInteger(s.eventSeq)) return false;
  if (!Array.isArray(s.log) || !Array.isArray(s.events)) return false;
  if (s.gukjinPi !== undefined && s.gukjinPi !== null && typeof s.gukjinPi !== 'boolean') return false;
  const all = [...s.hands[0], ...s.hands[1], ...s.floor, ...s.pile, ...s.caps[0], ...s.caps[1]];
  if (all.length !== 48 || new Set(all).size !== 48) return false;
  // remaining turns must line up with the pile
  const d = s.dummies as [number, number];
  const turnsLeft = s.hands[0].length + d[0] + s.hands[1].length + d[1];
  if (turnsLeft !== s.pile.length) return false;
  return true;
}

/**
 * Bring a saved state up to the current shape: v2 is validated as is; a v1 save (before
 * 첫뻑 · 연뻑 · 3뻑 and 나가리 배판) gets the new counters filled in. Anything else → null.
 */
export function migrateState(x: unknown): GsState | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  let cand: unknown = x;
  if (o.v === 1) {
    const turnNo = Number.isInteger(o.turnNo) ? (o.turnNo as number) : 1;
    const done = Math.max(0, turnNo - 1);
    const leader = o.leader === 1 ? 1 : 0;
    const tp: [number, number] = [0, 0];
    tp[leader] = Math.ceil(done / 2);
    tp[1 - leader] = Math.floor(done / 2);
    cand = { ...o, v: 2, turnsPlayed: tp, ppeokStreak: [0, 0], bonus: [0, 0], stake: 1 };
  }
  return isValidState(cand) ? cand : null;
}

/** Strip transient fields for saving. */
export function toSave(s: GsState): GsState {
  return { ...s, log: s.log.slice(-30) };
}
