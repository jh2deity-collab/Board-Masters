/*
 * Heads-up no-limit Texas Hold'em — pure state machine.
 * Seat 0 = player, seat 1 = AI. The button posts the small blind and acts first preflop, last postflop.
 * All functions are pure: they return new state objects.
 */
import { freshDeck, type Card } from './cards.ts';
import { bestFive, handDetail, handName } from './evaluator.ts';

export type Seat = 0 | 1;
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export const STARTING_STACK = 1000;
export const TOTAL_CHIPS = STARTING_STACK * 2;
export const HANDS_PER_LEVEL = 10;
/** Blind schedule [small, big]; the level rises every HANDS_PER_LEVEL hands and stays at the last entry. */
export const BLIND_LEVELS: readonly (readonly [number, number])[] = [
  [10, 20],
  [15, 30],
  [25, 50],
  [40, 80],
  [50, 100],
  [75, 150],
  [100, 200],
  [150, 300],
  [200, 400],
  [300, 600],
  [500, 1000],
];

export const blindLevelIndex = (handNo: number) =>
  Math.min(BLIND_LEVELS.length - 1, Math.floor((Math.max(1, handNo) - 1) / HANDS_PER_LEVEL));
export const blindsFor = (handNo: number) => BLIND_LEVELS[blindLevelIndex(handNo)];

export type ActionKind = 'sb' | 'bb' | 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface ActionRecord {
  seat: Seat;
  kind: ActionKind;
  street: Street;
  /** Chips added to the pot by this action. */
  amount: number;
  /** The seat's total bet on this street after the action. */
  to: number;
  allIn: boolean;
}

export interface SeatState {
  stack: number;
  /** Chips put in on the current street. */
  street: number;
  /** Chips put in during the whole hand. */
  total: number;
  hole: Card[];
  folded: boolean;
  /** Has voluntarily acted since the last bet/raise on this street. */
  acted: boolean;
}

export interface ShowdownHand {
  score: number;
  name: string;
  detail: string;
  five: Card[];
}

export interface HandResult {
  reason: 'fold' | 'showdown';
  winners: Seat[];
  pot: number;
  /** Chips paid to each seat from the pot. */
  payout: [number, number];
  /** Net change of each seat's stack over the hand. */
  net: [number, number];
  /** Uncalled bet returned to a seat, if any. */
  refund: { seat: Seat; amount: number } | null;
  hands: [ShowdownHand, ShowdownHand] | null;
}

export interface HandState {
  no: number;
  button: Seat;
  sb: number;
  bb: number;
  /** Undealt cards; the next card is deck[0]. */
  deck: Card[];
  board: Card[];
  street: Street;
  toAct: Seat | null;
  /** Highest total bet on this street. */
  bet: number;
  /** Minimum raise increment (the last full bet/raise size, at least the big blind). */
  minRaise: number;
  seats: [SeatState, SeatState];
  actions: ActionRecord[];
  /** Uncalled chips returned during the hand (shown in the log). */
  refund: { seat: Seat; amount: number } | null;
  result: HandResult | null;
}

export type PlayerAction =
  | { type: 'fold' }
  | { type: 'check' }
  | { type: 'call' }
  /** Bet (no bet yet) or raise; `to` is the seat's total street bet after the action. */
  | { type: 'raise'; to: number };

export interface Legal {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  /** Chips needed to call (capped by the stack: an all-in call for less). */
  callAmount: number;
  canRaise: boolean;
  /** Smallest legal raise-to (equals maxTo when only an all-in for less is possible). */
  minTo: number;
  /** Raise-to when all-in. */
  maxTo: number;
  /** true when the current street bet is 0 (the action is called a bet, not a raise). */
  isBet: boolean;
}

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const potSize = (h: HandState) => h.seats[0].total + h.seats[1].total;

function cloneHand(h: HandState): HandState {
  return {
    ...h,
    deck: h.deck.slice(),
    board: h.board.slice(),
    seats: [{ ...h.seats[0], hole: h.seats[0].hole.slice() }, { ...h.seats[1], hole: h.seats[1].hole.slice() }],
    actions: h.actions.slice(),
  };
}

function put(h: HandState, seat: Seat, amount: number): number {
  const p = h.seats[seat];
  const a = Math.max(0, Math.min(amount, p.stack));
  p.stack -= a;
  p.street += a;
  p.total += a;
  return a;
}

/** Deal a new hand. `stacks` are the seats' chips before the blinds. */
export function startHand(stacks: [number, number], no: number, button: Seat, rand: () => number = Math.random): HandState {
  const [sb, bb] = blindsFor(no);
  const deck = freshDeck(rand);
  const bbSeat = other(button);
  const mk = (stack: number): SeatState => ({ stack, street: 0, total: 0, hole: [], folded: false, acted: false });
  const h: HandState = {
    no,
    button,
    sb,
    bb,
    deck,
    board: [],
    street: 'preflop',
    toAct: null,
    bet: 0,
    minRaise: bb,
    seats: [mk(stacks[0]), mk(stacks[1])],
    actions: [],
    refund: null,
    result: null,
  };
  // Deal two cards each, one at a time, starting with the big blind (left of the button).
  for (let i = 0; i < 2; i++) {
    h.seats[bbSeat].hole.push(h.deck.shift()!);
    h.seats[button].hole.push(h.deck.shift()!);
  }
  const a1 = put(h, button, sb);
  h.actions.push({ seat: button, kind: 'sb', street: 'preflop', amount: a1, to: a1, allIn: h.seats[button].stack === 0 });
  const a2 = put(h, bbSeat, bb);
  h.actions.push({ seat: bbSeat, kind: 'bb', street: 'preflop', amount: a2, to: a2, allIn: h.seats[bbSeat].stack === 0 });
  h.bet = Math.max(a1, a2);
  const first = needsAction(h, button) ? button : needsAction(h, bbSeat) ? bbSeat : null;
  if (first === null) closeRound(h);
  else h.toAct = first;
  return h;
}

function needsAction(h: HandState, i: Seat): boolean {
  const p = h.seats[i];
  const o = h.seats[other(i)];
  if (p.folded || o.folded || p.stack === 0) return false;
  if (p.street < h.bet) return true;
  return !p.acted && o.stack > 0;
}

export function legalActions(h: HandState): Legal | null {
  if (h.toAct === null || h.result) return null;
  const p = h.seats[h.toAct];
  const o = h.seats[other(h.toAct)];
  const toCall = Math.max(0, h.bet - p.street);
  const maxTo = p.street + p.stack;
  const canRaise = p.stack > toCall && o.stack > 0;
  const minTo = Math.min(h.bet + h.minRaise, maxTo);
  return {
    canFold: toCall > 0,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, p.stack),
    canRaise,
    minTo: canRaise ? minTo : 0,
    maxTo: canRaise ? maxTo : 0,
    isBet: h.bet === 0,
  };
}

/** Clamp a raise-to amount into the legal range (used by the UI slider and the AI). */
export function clampRaise(h: HandState, to: number): number {
  const l = legalActions(h);
  if (!l || !l.canRaise) return 0;
  return Math.max(l.minTo, Math.min(l.maxTo, Math.round(to)));
}

export function isLegal(h: HandState, a: PlayerAction): boolean {
  const l = legalActions(h);
  if (!l) return false;
  switch (a.type) {
    case 'fold':
      return l.canFold;
    case 'check':
      return l.canCheck;
    case 'call':
      return l.canCall;
    case 'raise':
      return l.canRaise && Number.isInteger(a.to) && a.to >= l.minTo && a.to <= l.maxTo;
  }
}

/** Apply a player action. Throws on an illegal action. */
export function applyAction(state: HandState, a: PlayerAction): HandState {
  if (!isLegal(state, a)) throw new Error(`illegal action ${JSON.stringify(a)}`);
  const h = cloneHand(state);
  const seat = h.toAct!;
  const p = h.seats[seat];
  const street = h.street;

  if (a.type === 'fold') {
    p.folded = true;
    h.actions.push({ seat, kind: 'fold', street, amount: 0, to: p.street, allIn: false });
    finishByFold(h, other(seat));
    return h;
  }
  if (a.type === 'check') {
    p.acted = true;
    h.actions.push({ seat, kind: 'check', street, amount: 0, to: p.street, allIn: false });
  } else if (a.type === 'call') {
    const amt = put(h, seat, h.bet - p.street);
    p.acted = true;
    h.actions.push({ seat, kind: 'call', street, amount: amt, to: p.street, allIn: p.stack === 0 });
  } else {
    const kind: ActionKind = h.bet === 0 ? 'bet' : 'raise';
    const inc = a.to - h.bet;
    const amt = put(h, seat, a.to - p.street);
    // A full raise resets the minimum increment; an all-in for less does not.
    if (inc >= h.minRaise) h.minRaise = inc;
    h.bet = Math.max(h.bet, p.street);
    p.acted = true;
    h.seats[other(seat)].acted = false;
    h.actions.push({ seat, kind, street, amount: amt, to: p.street, allIn: p.stack === 0 });
  }

  const o = other(seat);
  const next = needsAction(h, o) ? o : needsAction(h, seat) ? seat : null;
  if (next === null) closeRound(h);
  else h.toAct = next;
  return h;
}

function returnUncalled(h: HandState) {
  const [a, b] = h.seats;
  const hi: Seat = a.street >= b.street ? 0 : 1;
  const diff = h.seats[hi].street - h.seats[other(hi)].street;
  if (diff > 0) {
    const p = h.seats[hi];
    p.stack += diff;
    p.street -= diff;
    p.total -= diff;
    h.refund = { seat: hi, amount: diff };
  }
}

function deal(h: HandState, n: number) {
  h.deck.shift(); // burn
  for (let i = 0; i < n; i++) h.board.push(h.deck.shift()!);
}

function closeRound(h: HandState) {
  returnUncalled(h);
  for (const p of h.seats) {
    p.street = 0;
    p.acted = false;
  }
  h.bet = 0;
  h.minRaise = h.bb;
  h.toAct = null;

  const allInRunout = h.seats[0].stack === 0 || h.seats[1].stack === 0;
  if (h.street === 'river' || allInRunout) {
    while (h.board.length < 5) deal(h, h.board.length === 0 ? 3 : 1);
    showdown(h);
    return;
  }
  if (h.street === 'preflop') {
    h.street = 'flop';
    deal(h, 3);
  } else if (h.street === 'flop') {
    h.street = 'turn';
    deal(h, 1);
  } else {
    h.street = 'river';
    deal(h, 1);
  }
  // Postflop the big blind (out of position) acts first.
  h.toAct = other(h.button);
}

function finishByFold(h: HandState, winner: Seat) {
  returnUncalled(h);
  const pot = potSize(h);
  const payout: [number, number] = [0, 0];
  payout[winner] = pot;
  h.seats[winner].stack += pot;
  h.toAct = null;
  h.result = {
    reason: 'fold',
    winners: [winner],
    pot,
    payout,
    net: [payout[0] - h.seats[0].total, payout[1] - h.seats[1].total],
    refund: h.refund,
    hands: null,
  };
}

function showdownHand(h: HandState, s: Seat): ShowdownHand {
  const { score, five } = bestFive([...h.seats[s].hole, ...h.board]);
  return { score, five, name: handName(score), detail: handDetail(score) };
}

function showdown(h: HandState) {
  h.street = 'showdown';
  const hands: [ShowdownHand, ShowdownHand] = [showdownHand(h, 0), showdownHand(h, 1)];
  const pot = potSize(h);
  const payout: [number, number] = [0, 0];
  let winners: Seat[];
  if (hands[0].score === hands[1].score) {
    winners = [0, 1];
    // Heads-up the matched pot is always even; an odd chip would go to the big blind (out of position).
    const half = Math.floor(pot / 2);
    const oop = other(h.button);
    payout[oop] = pot - half;
    payout[h.button] = half;
  } else {
    const w: Seat = hands[0].score > hands[1].score ? 0 : 1;
    winners = [w];
    payout[w] = pot;
  }
  h.seats[0].stack += payout[0];
  h.seats[1].stack += payout[1];
  h.result = {
    reason: 'showdown',
    winners,
    pot,
    payout,
    net: [payout[0] - h.seats[0].total, payout[1] - h.seats[1].total],
    refund: h.refund,
    hands,
  };
}

/* ------------------------------------------------------------------ */
/* Match                                                               */
/* ------------------------------------------------------------------ */

/** What the table showed at the end of a hand (for the recap panel). Only cards that were face up. */
export interface HandRecap {
  /** Community cards dealt by the end of the hand. */
  board: Card[];
  /** The player's hole cards. */
  mine: Card[];
  /** The AI's hole cards — only when they were shown at showdown. */
  ai: Card[] | null;
  /** Showdown hand descriptions (null when the hand ended by a fold). */
  myHand: string | null;
  aiHand: string | null;
  /** The seat that folded, if any, and the street it happened on. */
  folder: Seat | null;
  street: Street;
}

export interface HistoryEntry {
  no: number;
  /** 0 = player, 1 = AI, 'split' */
  winner: Seat | 'split';
  pot: number;
  /** e.g. '풀하우스' or '폴드' */
  how: string;
  /** Player's net for the hand. */
  net: number;
  recap?: HandRecap;
}

/** Per-seat tendencies over the match, used by the stronger AI levels to model the opponent. */
export interface Profile {
  hands: number;
  /** Hands where the seat voluntarily put chips in preflop. */
  vpip: number;
  /** Bets + raises (all streets). */
  aggr: number;
  /** Calls (all streets). */
  passive: number;
  /** Folds when facing a bet. */
  folds: number;
  /** Hands with a preflop raise. */
  pfr: number;
  /** Hands as the button (small blind) with a decision in an unopened pot, and what it did there. */
  sbHands: number;
  sbRaise: number;
  sbLimp: number;
  sbFold: number;
  /** Preflop decisions facing a voluntary raise: total, folds, re-raises. */
  preFaced: number;
  preFolds: number;
  preReraise: number;
  /** Hands with a voluntary preflop all-in. */
  preAllIn: number;
  /** Sum over faced raises/bets of (call amount ÷ pot), in thousandths — the typical size the folds were against. */
  preSize: number;
  postSize: number;
  /** Postflop: bets + raises, calls, checks, decisions facing a bet, folds to a bet. */
  postAggr: number;
  postCalls: number;
  postChecks: number;
  postFaced: number;
  postFolds: number;
  /** Hands that reached showdown. */
  showdowns: number;
}

const PROFILE_KEYS = [
  'hands', 'vpip', 'aggr', 'passive', 'folds', 'pfr', 'sbHands', 'sbRaise', 'sbLimp', 'sbFold',
  'preFaced', 'preFolds', 'preReraise', 'preAllIn', 'preSize', 'postSize', 'postAggr', 'postCalls', 'postChecks', 'postFaced', 'postFolds', 'showdowns',
] as const satisfies readonly (keyof Profile)[];

export const emptyProfile = (): Profile => {
  const p = {} as Profile;
  for (const k of PROFILE_KEYS) p[k] = 0;
  return p;
};

/** A profile from saved data; missing counters (older saves) start at 0. Null when malformed. */
function normalizeProfile(x: unknown): Profile | null {
  if (!x || typeof x !== 'object') return null;
  const src = x as Record<string, unknown>;
  const p = emptyProfile();
  for (const k of PROFILE_KEYS) {
    const v = src[k];
    if (v === undefined) continue;
    if (!isInt(v)) return null;
    p[k] = v;
  }
  return p;
}

/** Fold one finished hand into a seat's tendencies. */
export function updateProfile(prev: Profile, h: HandState, s: Seat): Profile {
  const p = { ...prev };
  p.hands++;
  const bets: [number, number] = [0, 0];
  let pot = 0;
  let street: Street = 'preflop';
  let voluntary = false; // a bet/raise (not a blind) is outstanding on this street
  let vpip = false;
  let pfr = false;
  let jam = false;
  let firstSb = true;
  for (const a of h.actions) {
    if (a.street !== street) {
      street = a.street;
      bets[0] = bets[1] = 0;
      voluntary = false;
    }
    if (a.kind === 'sb' || a.kind === 'bb') {
      bets[a.seat] = a.to;
      pot += a.amount;
      continue;
    }
    const facing = bets[other(a.seat)] > bets[a.seat];
    const sizeK = facing && pot > 0 ? Math.round(((bets[other(a.seat)] - bets[a.seat]) / pot) * 1000) : 0;
    if (a.seat === s) {
      const aggressive = a.kind === 'bet' || a.kind === 'raise';
      if (aggressive) p.aggr++;
      else if (a.kind === 'call') p.passive++;
      else if (a.kind === 'fold') p.folds++;
      if (street === 'preflop') {
        if (a.kind !== 'fold' && a.kind !== 'check') vpip = true;
        if (aggressive) pfr = true;
        if (aggressive && a.allIn) jam = true;
        if (firstSb && s === h.button && !voluntary) {
          p.sbHands++;
          if (aggressive) p.sbRaise++;
          else if (a.kind === 'call') p.sbLimp++;
          else if (a.kind === 'fold') p.sbFold++;
        }
        if (facing && voluntary) {
          p.preFaced++;
          p.preSize += sizeK;
          if (a.kind === 'fold') p.preFolds++;
          else if (aggressive) p.preReraise++;
        }
      } else {
        if (aggressive) p.postAggr++;
        else if (a.kind === 'call') p.postCalls++;
        else if (a.kind === 'check') p.postChecks++;
        if (facing) {
          p.postFaced++;
          p.postSize += sizeK;
          if (a.kind === 'fold') p.postFolds++;
        }
      }
    }
    if (a.seat === h.button && street === 'preflop') firstSb = false;
    if (a.kind === 'bet' || a.kind === 'raise') voluntary = true;
    bets[a.seat] = a.to;
    pot += a.amount;
  }
  if (vpip) p.vpip++;
  if (pfr) p.pfr++;
  if (jam) p.preAllIn++;
  if (h.result?.reason === 'showdown') p.showdowns++;
  return p;
}

export interface MatchState {
  v: 2;
  firstButton: Seat;
  hand: HandState;
  history: HistoryEntry[];
  profile: [Profile, Profile];
  biggestPot: number;
  /** Set once the match is decided. */
  winner: Seat | null;
  /** Result already reported to the app (guards against double recording). */
  recorded: boolean;
}

export function newMatch(rand: () => number = Math.random): MatchState {
  const firstButton: Seat = rand() < 0.5 ? 0 : 1;
  return {
    v: 2,
    firstButton,
    hand: startHand([STARTING_STACK, STARTING_STACK], 1, firstButton, rand),
    history: [],
    profile: [emptyProfile(), emptyProfile()],
    biggestPot: 0,
    winner: null,
    recorded: false,
  };
}

function recapOf(h: HandState): HandRecap {
  const r = h.result!;
  const fold = h.actions.find((a) => a.kind === 'fold');
  return {
    board: h.board.slice(),
    mine: h.seats[0].hole.slice(),
    ai: r.reason === 'showdown' ? h.seats[1].hole.slice() : null,
    myHand: r.hands ? r.hands[0].detail : null,
    aiHand: r.hands ? r.hands[1].detail : null,
    folder: fold ? fold.seat : null,
    street: fold ? fold.street : 'showdown',
  };
}

/** Fold the finished hand into history/profile; sets `winner` if a stack is empty. */
export function concludeHand(m: MatchState): MatchState {
  const h = m.hand;
  const r = h.result;
  if (!r) return m;
  if (m.history.length && m.history[m.history.length - 1].no === h.no) return m; // already concluded
  const how =
    r.reason === 'fold'
      ? '폴드'
      : r.winners.length === 2
        ? r.hands![0].name
        : r.hands![r.winners[0]].name;
  const entry: HistoryEntry = {
    no: h.no,
    winner: r.winners.length === 2 ? 'split' : r.winners[0],
    pot: r.pot,
    how,
    net: r.net[0],
    recap: recapOf(h),
  };
  const profile: [Profile, Profile] = [updateProfile(m.profile[0], h, 0), updateProfile(m.profile[1], h, 1)];
  const out = h.seats[0].stack === 0 ? 1 : h.seats[1].stack === 0 ? 0 : null;
  return {
    ...m,
    history: [...m.history, entry].slice(-50),
    profile,
    biggestPot: Math.max(m.biggestPot, r.pot),
    winner: out as Seat | null,
  };
}

export function nextHand(m: MatchState, rand: () => number = Math.random): MatchState {
  const c = concludeHand(m);
  if (c.winner !== null) return c;
  const no = c.hand.no + 1;
  const button: Seat = ((c.firstButton + no - 1) % 2) as Seat;
  return { ...c, hand: startHand([c.hand.seats[0].stack, c.hand.seats[1].stack], no, button, rand) };
}

/** Chips on the table must always total TOTAL_CHIPS. */
export function chipsInPlay(h: HandState): number {
  const inPot = h.result ? 0 : potSize(h);
  return h.seats[0].stack + h.seats[1].stack + inPot;
}

/* ------------------------------------------------------------------ */
/* Saved sessions                                                      */
/* ------------------------------------------------------------------ */

/*
 * The saved session never contains the undealt deck: anyone can read localStorage, so a stored deck
 * would reveal the coming board. Only cards that are already dealt (both hands, the board) are kept.
 * On resume the unseen remainder (including the burn cards, which were never shown) is reshuffled.
 * From the player's point of view every unseen card is equally likely to come next either way, so the
 * resumed hand is exactly as fair as the original, and it stays consistent with everything already dealt.
 */
export type SavedHand = Omit<HandState, 'deck'>;
export interface SavedMatch extends Omit<MatchState, 'hand'> {
  hand: SavedHand;
}

export function toSaved(m: MatchState): SavedMatch {
  const hand: Partial<HandState> = { ...m.hand };
  delete hand.deck;
  return { ...m, hand: hand as SavedHand };
}

/** Rebuild the undealt deck from the cards not yet seen (burns already taken out). */
function reshuffledDeck(h: SavedHand, rand: () => number): Card[] | null {
  const seen = new Set<number>();
  const all: unknown[] = [...h.board, ...h.seats[0].hole, ...h.seats[1].hole];
  for (const c of all) {
    if (!isCard(c)) return null;
    seen.add(c as number);
  }
  if (seen.size !== all.length) return null;
  const deck: Card[] = [];
  for (let c = 0; c < 52; c++) if (!seen.has(c)) deck.push(c);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = deck[i];
    deck[i] = deck[j];
    deck[j] = t;
  }
  return deck.slice(burnCount(h.board.length));
}

function sanitizeRecap(x: unknown): HandRecap | undefined {
  const r = x as HandRecap;
  if (!r || typeof r !== 'object') return undefined;
  const cards = (a: unknown, n: number[]) => Array.isArray(a) && n.includes(a.length) && a.every(isCard);
  if (!cards(r.board, [0, 3, 4, 5]) || !cards(r.mine, [2]) || !(r.ai === null || cards(r.ai, [2]))) return undefined;
  if (!(r.folder === null || isSeat(r.folder)) || !STREETS.includes(r.street)) return undefined;
  const txt = (s: unknown) => s === null || typeof s === 'string';
  if (!txt(r.myHand) || !txt(r.aiHand)) return undefined;
  return r;
}

/**
 * Resume a saved session (current format, or the older v1 format that still carried the deck; that
 * deck is discarded). Returns null for anything malformed, tampered with or already finished.
 */
export function restoreMatch(x: unknown, rand: () => number = Math.random): MatchState | null {
  try {
    if (!x || typeof x !== 'object') return null;
    const src = JSON.parse(JSON.stringify(x)) as Omit<SavedMatch, 'v'> & { v: number; hand: SavedHand & { deck?: unknown } };
    if (src.v !== 1 && src.v !== 2) return null;
    const sh = src.hand;
    if (!sh || typeof sh !== 'object' || !Array.isArray(sh.board) || !Array.isArray(sh.seats) || sh.seats.length !== 2) return null;
    if (!sh.seats.every((s) => s && Array.isArray(s.hole))) return null;
    delete sh.deck;
    const deck = reshuffledDeck(sh, rand);
    if (!deck) return null;
    if (!Array.isArray(src.profile) || src.profile.length !== 2) return null;
    const p0 = normalizeProfile(src.profile[0]);
    const p1 = normalizeProfile(src.profile[1]);
    if (!p0 || !p1) return null;
    if (!Array.isArray(src.history)) return null;
    const history: HistoryEntry[] = [];
    for (const e of src.history as unknown[]) {
      const he = e as HistoryEntry;
      if (!he || typeof he !== 'object' || !isInt(he.no) || !isInt(he.pot) || typeof he.how !== 'string' || typeof he.net !== 'number') return null;
      if (!(he.winner === 'split' || isSeat(he.winner))) return null;
      history.push({ no: he.no, winner: he.winner, pot: he.pot, how: he.how, net: he.net, recap: sanitizeRecap(he.recap) });
    }
    const m: MatchState = {
      ...src,
      v: 2,
      hand: { ...sh, deck },
      history,
      profile: [p0, p1],
    };
    return validateMatch(m);
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isSeat = (x: unknown): x is Seat => x === 0 || x === 1;
const isCard = (x: unknown) => isInt(x) && x < 52;
const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];
const BOARD_LEN: Record<Street, number[]> = { preflop: [0], flop: [3], turn: [4], river: [5], showdown: [5] };

/** Returns the (in-memory) match if it is structurally sound and conserves chips, otherwise null. */
export function validateMatch(x: unknown): MatchState | null {
  try {
    const m = x as MatchState;
    if (!m || typeof m !== 'object' || m.v !== 2 || !isSeat(m.firstButton)) return null;
    if (!Array.isArray(m.history) || !Array.isArray(m.profile) || m.profile.length !== 2) return null;
    if (!m.profile.every((p) => normalizeProfile(p))) return null;
    if (!isInt(m.biggestPot)) return null;
    if (m.winner !== null || m.recorded) return null; // finished matches are not resumed
    const h = m.hand;
    if (!h || !isInt(h.no) || h.no < 1 || !isSeat(h.button) || !STREETS.includes(h.street)) return null;
    const [sb, bb] = blindsFor(h.no);
    if (h.sb !== sb || h.bb !== bb) return null;
    if (h.button !== (m.firstButton + h.no - 1) % 2) return null;
    if (!Array.isArray(h.deck) || !Array.isArray(h.board) || !Array.isArray(h.seats) || h.seats.length !== 2) return null;
    if (!Array.isArray(h.actions)) return null;
    const cards: unknown[] = [...h.deck, ...h.board];
    for (const s of h.seats) {
      if (!s || !isInt(s.stack) || !isInt(s.street) || !isInt(s.total) || !Array.isArray(s.hole) || s.hole.length !== 2) return null;
      if (typeof s.folded !== 'boolean' || typeof s.acted !== 'boolean' || s.street > s.total) return null;
      cards.push(...s.hole);
    }
    if (!cards.every(isCard) || new Set(cards).size !== cards.length) return null;
    if (h.deck.length + h.board.length + 4 + burnCount(h.board.length) !== 52) return null;
    if (!BOARD_LEN[h.street].includes(h.board.length) && !(h.result && h.result.reason === 'fold')) return null;
    if (!isInt(h.bet) || !isInt(h.minRaise) || h.minRaise < bb) return null;
    if (h.result) {
      if (h.toAct !== null) return null;
      if (h.seats[0].stack + h.seats[1].stack !== TOTAL_CHIPS) return null;
      if (!Array.isArray(h.result.winners) || !isInt(h.result.pot)) return null;
    } else {
      if (!isSeat(h.toAct)) return null;
      if (chipsInPlay(h) !== TOTAL_CHIPS) return null;
      if (h.bet !== Math.max(h.seats[0].street, h.seats[1].street)) return null;
      if (!legalActions(h)) return null;
    }
    return m;
  } catch {
    return null;
  }
}

function burnCount(boardLen: number) {
  return boardLen === 0 ? 0 : boardLen === 3 ? 1 : boardLen === 4 ? 2 : 3;
}
