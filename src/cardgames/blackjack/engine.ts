/*
 * Blackjack rules engine — pure TypeScript, no React.
 *
 * House rules (also shown in the in-game rules dialog):
 *  - 6-deck shoe; reshuffled before a round once the cut card (~75% penetration) is reached.
 *  - Dealer stands on all 17s (S17), hits 16 and soft 16 or less.
 *  - Dealer peeks for blackjack with an Ace or 10-value card up (American hole card).
 *  - Blackjack pays 3:2. Insurance (half the bet) pays 2:1 when the dealer shows an Ace.
 *  - Double on any first two cards, including after a split (DAS). Not on split Aces.
 *  - Split any two cards of equal value (10·J·Q·K count as equal) up to 3 times (4 hands).
 *    Split Aces receive one card each and cannot be re-split; 21 after a split is not a blackjack.
 *  - Late surrender on the first two cards of the original hand (after the dealer peek): half the bet back.
 *  - Bets 5–500 in steps of 5. Every amount in the game is a multiple of 0.5 chip.
 *
 * Every action takes a state and returns a new state (input is never mutated).
 */
import type { PlayingCardData, Rank, Suit } from '../shared/types.ts';
import { SUITS, shuffle } from '../shared/types.ts';

export type StdCard = Extract<PlayingCardData, { kind: 'std' }>;

export const DECKS = 6;
export const PENETRATION = 0.75;
export const MIN_BET = 5;
export const MAX_BET = 500;
export const START_BANKROLL = 1000;
export const MAX_HANDS = 4;
export const CHIP_VALUES = [5, 25, 100, 500] as const;
export const HISTORY_LIMIT = 12;

export type Rand = () => number;

/** A card on the table with the order in which it was dealt (drives the dealing animation). */
export interface Dealt {
  c: StdCard;
  seq: number;
}

export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust' | 'surrender';

export interface Hand {
  cards: Dealt[];
  bet: number;
  doubled: boolean;
  /** Created by a split. */
  split: boolean;
  splitAces: boolean;
  surrendered: boolean;
  done: boolean;
  result: HandResult | null;
  /** Chips returned to the bankroll at settlement (stake included). */
  payout: number;
}

export type Phase = 'insurance' | 'player' | 'settled';

export interface RoundSummary {
  wagered: number;
  returned: number;
  net: number;
  outcome: 'win' | 'loss' | 'draw';
  summary: string;
}

export interface Round {
  id: number;
  phase: Phase;
  dealer: Dealt[];
  hands: Hand[];
  active: number;
  baseBet: number;
  insuranceOffered: boolean;
  /** Chips put on insurance (0 if declined / not offered). */
  insurance: number;
  /** Dealer checked the hole card for blackjack. */
  peeked: boolean;
  dealerBlackjack: boolean;
  /** seq at which the hole card is turned over (null while still face down). */
  holeSeq: number | null;
  /** Last seq used in this round. */
  seq: number;
  /** A fresh shoe was brought in before this round. */
  reshuffled: boolean;
  result: RoundSummary | null;
}

export interface Shoe {
  cards: StdCard[];
  size: number;
  /** Reshuffle before a round when this many cards (or fewer) remain. */
  cut: number;
}

export interface HistoryEntry {
  id: number;
  net: number;
  bet: number;
  label: string;
}

export interface Stats {
  rounds: number;
  wins: number;
  losses: number;
  pushes: number;
  blackjacks: number;
  /** Net chips won since the last (re)buy. */
  net: number;
  rebuys: number;
  /** Most chips held at any time. */
  peak: number;
  /** Largest single-round net win. */
  biggestWin: number;
}

export interface GameState {
  v: 1;
  bankroll: number;
  /** Chips on the betting circle that have not been dealt yet (still part of bankroll). */
  pendingBet: number;
  lastBet: number;
  shoe: Shoe;
  round: Round | null;
  history: HistoryEntry[];
  stats: Stats;
  nextId: number;
}

/* ------------------------------------------------------------------ */
/* Cards & totals                                                      */
/* ------------------------------------------------------------------ */

export function cardValue(c: StdCard): number {
  return c.rank === 1 ? 1 : c.rank >= 10 ? 10 : c.rank;
}

export interface Total {
  /** Best total (aces counted as 11 where possible). */
  total: number;
  /** Total with every ace counted as 1. */
  hard: number;
  /** An ace is being counted as 11. */
  soft: boolean;
  bust: boolean;
}

export function handTotal(cards: readonly (StdCard | Dealt)[]): Total {
  let hard = 0;
  let ace = false;
  for (const x of cards) {
    const c = 'c' in x ? x.c : x;
    hard += cardValue(c);
    if (c.rank === 1) ace = true;
  }
  const soft = ace && hard + 10 <= 21;
  const total = soft ? hard + 10 : hard;
  return { total, hard, soft, bust: total > 21 };
}

/** '7 / 17' for soft hands still in play, otherwise the single best total. */
export function totalLabel(cards: readonly (StdCard | Dealt)[], final = false): string {
  const t = handTotal(cards);
  if (t.soft && !final && t.total < 21) return `${t.hard} / ${t.total}`;
  return String(t.total);
}

export function isNatural(cards: readonly (StdCard | Dealt)[]): boolean {
  return cards.length === 2 && handTotal(cards).total === 21;
}

/** Blackjack counts only on the original, unsplit two-card hand. */
export function handIsBlackjack(h: Hand): boolean {
  return !h.split && isNatural(h.cards);
}

/* ------------------------------------------------------------------ */
/* Shoe                                                                */
/* ------------------------------------------------------------------ */

export function freshShoe(rand: Rand = Math.random, decks = DECKS): Shoe {
  const cards: StdCard[] = [];
  for (let d = 0; d < decks; d++) {
    for (const suit of SUITS) for (let r = 1; r <= 13; r++) cards.push({ kind: 'std', suit, rank: r as Rank });
  }
  const size = cards.length;
  // Cut card around 75% penetration, nudged by a few cards like a real dealer
  const cut = Math.round(size * (1 - PENETRATION) + (rand() - 0.5) * 8);
  return { cards: shuffle(cards, rand), size, cut };
}

export function needsShuffle(shoe: Shoe): boolean {
  return shoe.cards.length <= shoe.cut;
}

/** Fraction of the shoe already dealt (0–1). */
export function penetration(shoe: Shoe): number {
  return 1 - shoe.cards.length / shoe.size;
}

/* ------------------------------------------------------------------ */
/* Hi-Lo card counting (practice aid)                                  */
/* ------------------------------------------------------------------ */

/** Hi-Lo tag: 2–6 → +1, 7–9 → 0, 10·J·Q·K·A → −1. */
export function hiLo(c: StdCard): -1 | 0 | 1 {
  const v = cardValue(c);
  return v >= 2 && v <= 6 ? 1 : v >= 7 && v <= 9 ? 0 : -1;
}

export interface CountInfo {
  /** Running count of every card seen since the last shuffle. */
  running: number;
  /** Decks not yet seen (shoe + cards dealt face-down / not yet shown). */
  decksLeft: number;
  /** Running count per remaining deck. */
  trueCount: number;
}

/**
 * Hi-Lo count of the cards seen since the shuffle. A full shoe sums to 0, so the running count is
 * minus the tags still unseen: the shoe plus `hidden` (dealt but not visible yet, e.g. the hole card).
 */
export function countInfo(shoe: Shoe, hidden: readonly StdCard[] = []): CountInfo {
  let unseen = 0;
  for (const c of shoe.cards) unseen += hiLo(c);
  for (const c of hidden) unseen += hiLo(c);
  const running = 0 - unseen; // (not -unseen: no negative zero)
  const decksLeft = Math.max(0.25, (shoe.cards.length + hidden.length) / 52);
  return { running, decksLeft, trueCount: running / decksLeft };
}

/* ------------------------------------------------------------------ */
/* Game setup                                                          */
/* ------------------------------------------------------------------ */

const emptyStats = (bankroll: number): Stats => ({
  rounds: 0,
  wins: 0,
  losses: 0,
  pushes: 0,
  blackjacks: 0,
  net: 0,
  rebuys: 0,
  peak: bankroll,
  biggestWin: 0,
});

export function createGame(rand: Rand = Math.random, bankroll = START_BANKROLL): GameState {
  return {
    v: 1,
    bankroll,
    pendingBet: 0,
    lastBet: 0,
    shoe: freshShoe(rand),
    round: null,
    history: [],
    stats: emptyStats(bankroll),
    nextId: 1,
  };
}

/** Copy everything an action may mutate (cards themselves are never mutated, so they are shared). */
function clone(s: GameState): GameState {
  const r = s.round;
  return {
    ...s,
    shoe: { ...s.shoe, cards: s.shoe.cards.slice() },
    round: r && {
      ...r,
      dealer: r.dealer.slice(),
      hands: r.hands.map((h) => ({ ...h, cards: h.cards.slice() })),
      result: r.result && { ...r.result },
    },
    history: s.history.slice(),
    stats: { ...s.stats },
  };
}

export function isBetting(s: GameState): boolean {
  return s.round === null || s.round.phase === 'settled';
}

export function isBroke(s: GameState): boolean {
  return isBetting(s) && s.pendingBet === 0 && s.bankroll < MIN_BET;
}

/** Largest legal opening bet right now. */
export function maxBet(s: GameState): number {
  return Math.min(MAX_BET, Math.floor(s.bankroll / MIN_BET) * MIN_BET);
}

/* ------------------------------------------------------------------ */
/* Betting                                                             */
/* ------------------------------------------------------------------ */

/** Add a chip to the betting circle (clears a finished round off the felt). */
export function addChip(s: GameState, value: number): GameState {
  if (!isBetting(s) || value <= 0 || value % MIN_BET !== 0) return s;
  const next = Math.min(s.pendingBet + value, maxBet(s));
  if (next === s.pendingBet) return s;
  return { ...s, round: null, pendingBet: next };
}

export function clearBet(s: GameState): GameState {
  if (!isBetting(s) || s.pendingBet === 0) return s;
  return { ...s, pendingBet: 0 };
}

/** Put last round's bet back on the circle, optionally doubled (capped by table max and chips). */
export function rebet(s: GameState, multiplier = 1): GameState {
  if (!isBetting(s) || s.lastBet <= 0) return s;
  const amount = Math.min(s.lastBet * multiplier, maxBet(s));
  if (amount < MIN_BET) return s;
  return { ...s, round: null, pendingBet: amount };
}

export function rebuy(s: GameState): GameState {
  if (!isBroke(s)) return s;
  return {
    ...s,
    bankroll: START_BANKROLL,
    pendingBet: 0,
    lastBet: Math.min(s.lastBet, START_BANKROLL),
    stats: { ...s.stats, net: 0, rebuys: s.stats.rebuys + 1, peak: Math.max(s.stats.peak, START_BANKROLL) },
  };
}

/* ------------------------------------------------------------------ */
/* Dealing helpers (mutate a cloned state)                             */
/* ------------------------------------------------------------------ */

function draw(s: GameState, r: Round, rand: Rand): Dealt {
  if (s.shoe.cards.length === 0) s.shoe = freshShoe(rand); // safety net; the cut card makes this practically unreachable
  const c = s.shoe.cards.pop()!;
  r.seq += 1;
  return { c, seq: r.seq };
}

function newHand(cards: Dealt[], bet: number): Hand {
  return {
    cards,
    bet,
    doubled: false,
    split: false,
    splitAces: false,
    surrendered: false,
    done: false,
    result: null,
    payout: 0,
  };
}

const upCard = (r: Round) => r.dealer[0].c;

/** Deal the pending bet. */
export function deal(s0: GameState, rand: Rand = Math.random): GameState {
  if (!isBetting(s0)) return s0;
  const bet = s0.pendingBet;
  if (bet < MIN_BET || bet > MAX_BET || bet > s0.bankroll || bet % MIN_BET !== 0) return s0;
  const s = clone(s0);
  const reshuffled = needsShuffle(s.shoe);
  if (reshuffled) s.shoe = freshShoe(rand);
  s.bankroll -= bet;
  s.pendingBet = 0;
  s.lastBet = bet;
  const r: Round = {
    id: s.nextId++,
    phase: 'player',
    dealer: [],
    hands: [],
    active: 0,
    baseBet: bet,
    insuranceOffered: false,
    insurance: 0,
    peeked: false,
    dealerBlackjack: false,
    holeSeq: null,
    seq: 0,
    reshuffled,
    result: null,
  };
  const p1 = draw(s, r, rand);
  const d1 = draw(s, r, rand);
  const p2 = draw(s, r, rand);
  const d2 = draw(s, r, rand);
  r.hands = [newHand([p1, p2], bet)];
  r.dealer = [d1, d2];
  s.round = r;
  if (upCard(r).rank === 1) {
    r.phase = 'insurance';
    r.insuranceOffered = true;
    return s;
  }
  peekAndContinue(s, r, rand);
  return s;
}

function peekAndContinue(s: GameState, r: Round, rand: Rand) {
  const up = cardValue(upCard(r));
  if (up === 1 || up === 10) {
    r.peeked = true;
    if (isNatural(r.dealer)) {
      r.dealerBlackjack = true;
      r.hands[0].done = true;
      finishRound(s, r, rand, false);
      return;
    }
  }
  if (handIsBlackjack(r.hands[0])) {
    r.hands[0].done = true;
    finishRound(s, r, rand, false);
    return;
  }
  r.phase = 'player';
  r.active = 0;
}

/** Insurance costs half the original bet. */
export function insuranceCost(r: Round): number {
  return r.baseBet / 2;
}

export function resolveInsurance(s0: GameState, take: boolean, rand: Rand = Math.random): GameState {
  const r0 = s0.round;
  if (!r0 || r0.phase !== 'insurance') return s0;
  if (take && s0.bankroll < insuranceCost(r0)) return s0;
  const s = clone(s0);
  const r = s.round!;
  if (take) {
    r.insurance = insuranceCost(r);
    s.bankroll -= r.insurance;
  }
  r.phase = 'player';
  peekAndContinue(s, r, rand);
  return s;
}

/* ------------------------------------------------------------------ */
/* Player actions                                                      */
/* ------------------------------------------------------------------ */

export interface Legal {
  hit: boolean;
  stand: boolean;
  double: boolean;
  split: boolean;
  surrender: boolean;
  insurance: boolean;
  declineInsurance: boolean;
}

const NONE: Legal = {
  hit: false,
  stand: false,
  double: false,
  split: false,
  surrender: false,
  insurance: false,
  declineInsurance: false,
};

export function legalActions(s: GameState): Legal {
  const r = s.round;
  if (!r) return NONE;
  if (r.phase === 'insurance') {
    return { ...NONE, insurance: s.bankroll >= insuranceCost(r), declineInsurance: true };
  }
  if (r.phase !== 'player') return NONE;
  const h = r.hands[r.active];
  if (!h || h.done) return NONE;
  const two = h.cards.length === 2;
  const pair = two && cardValue(h.cards[0].c) === cardValue(h.cards[1].c);
  return {
    ...NONE,
    hit: true,
    stand: true,
    double: two && !h.splitAces && s.bankroll >= h.bet,
    split: pair && !h.splitAces && r.hands.length < MAX_HANDS && s.bankroll >= h.bet,
    surrender: two && r.hands.length === 1 && !h.split,
  };
}

export type PlayerAction = 'hit' | 'stand' | 'double' | 'split' | 'surrender';

export function act(s0: GameState, action: PlayerAction, rand: Rand = Math.random): GameState {
  if (!legalActions(s0)[action]) return s0;
  const s = clone(s0);
  const r = s.round!;
  const h = r.hands[r.active];
  switch (action) {
    case 'hit': {
      h.cards.push(draw(s, r, rand));
      if (handTotal(h.cards).total >= 21) h.done = true;
      break;
    }
    case 'stand':
      h.done = true;
      break;
    case 'double': {
      s.bankroll -= h.bet;
      h.bet *= 2;
      h.doubled = true;
      h.cards.push(draw(s, r, rand));
      h.done = true;
      break;
    }
    case 'surrender':
      h.surrendered = true;
      h.done = true;
      break;
    case 'split': {
      s.bankroll -= h.bet;
      const aces = h.cards[0].c.rank === 1;
      const second = newHand([h.cards[1]], h.bet);
      h.cards = [h.cards[0]];
      h.split = second.split = true;
      h.splitAces = second.splitAces = aces;
      r.hands.splice(r.active + 1, 0, second);
      h.cards.push(draw(s, r, rand));
      if (aces) {
        // One card each, then both hands are finished
        second.cards.push(draw(s, r, rand));
        h.done = second.done = true;
      } else if (handTotal(h.cards).total === 21) {
        h.done = true;
      }
      break;
    }
  }
  if (h.done) advance(s, r, rand);
  return s;
}

/** Move to the next unfinished hand, or let the dealer play. */
function advance(s: GameState, r: Round, rand: Rand) {
  for (let i = r.active + 1; i < r.hands.length; i++) {
    const h = r.hands[i];
    if (h.done) continue;
    if (h.cards.length === 1) {
      h.cards.push(draw(s, r, rand));
      if (handTotal(h.cards).total === 21) {
        h.done = true;
        continue;
      }
    }
    r.active = i;
    return;
  }
  finishRound(s, r, rand, true);
}

function finishRound(s: GameState, r: Round, rand: Rand, dealerMayDraw: boolean) {
  r.seq += 1;
  r.holeSeq = r.seq;
  const live = r.hands.some((h) => !h.surrendered && !handTotal(h.cards).bust);
  if (dealerMayDraw && live && !r.hands.every(handIsBlackjack)) {
    // S17: draw to 16, stand on every 17 (soft 17 included)
    while (handTotal(r.dealer).total < 17) r.dealer.push(draw(s, r, rand));
  }
  if (!r.dealerBlackjack && isNatural(r.dealer)) r.dealerBlackjack = true;
  settle(s, r);
}

/* ------------------------------------------------------------------ */
/* Settlement                                                          */
/* ------------------------------------------------------------------ */

export function signed(n: number): string {
  if (n === 0) return '±0';
  return `${n > 0 ? '+' : '−'}${formatChips(Math.abs(n))}`;
}

export function formatChips(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function settle(s: GameState, r: Round) {
  const dealer = handTotal(r.dealer);
  for (const h of r.hands) {
    const t = handTotal(h.cards);
    if (h.surrendered) {
      h.result = 'surrender';
      h.payout = h.bet / 2;
    } else if (t.bust) {
      h.result = 'bust';
      h.payout = 0;
    } else if (handIsBlackjack(h)) {
      h.result = r.dealerBlackjack ? 'push' : 'blackjack';
      h.payout = r.dealerBlackjack ? h.bet : h.bet * 2.5;
    } else if (r.dealerBlackjack) {
      h.result = 'lose';
      h.payout = 0;
    } else if (dealer.bust || t.total > dealer.total) {
      h.result = 'win';
      h.payout = h.bet * 2;
    } else if (t.total === dealer.total) {
      h.result = 'push';
      h.payout = h.bet;
    } else {
      h.result = 'lose';
      h.payout = 0;
    }
    h.done = true;
  }
  const insurancePayout = r.dealerBlackjack ? r.insurance * 3 : 0;
  const wagered = r.hands.reduce((a, h) => a + h.bet, 0) + r.insurance;
  const returned = r.hands.reduce((a, h) => a + h.payout, 0) + insurancePayout;
  const net = returned - wagered;
  s.bankroll += returned;
  const outcome = net > 0 ? 'win' : net < 0 ? 'loss' : 'draw';
  const summary = summarize(r, net, dealer.bust);
  r.result = { wagered, returned, net, outcome, summary };
  r.phase = 'settled';

  const st = s.stats;
  st.rounds += 1;
  if (outcome === 'win') st.wins += 1;
  else if (outcome === 'loss') st.losses += 1;
  else st.pushes += 1;
  if (r.hands.some((h) => h.result === 'blackjack')) st.blackjacks += 1;
  st.net += net;
  st.peak = Math.max(st.peak, s.bankroll);
  st.biggestWin = Math.max(st.biggestWin, net);
  s.history = [{ id: r.id, net, bet: r.baseBet, label: summary.replace(/\s*[+−±][\d,.]+$/, '') }, ...s.history].slice(
    0,
    HISTORY_LIMIT,
  );
}

export const RESULT_LABEL: Record<HandResult, string> = {
  blackjack: '블랙잭',
  win: '승리',
  push: '푸시',
  lose: '패배',
  bust: '버스트',
  surrender: '서렌더',
};

function summarize(r: Round, net: number, dealerBust: boolean): string {
  const tail = signed(net);
  const ins = r.insurance > 0 ? (r.dealerBlackjack ? ' · 보험 적중' : ' · 보험 실패') : '';
  if (r.hands.length > 1) {
    const w = r.hands.filter((h) => h.result === 'win').length;
    const l = r.hands.filter((h) => h.result === 'lose' || h.result === 'bust').length;
    const p = r.hands.filter((h) => h.result === 'push').length;
    const parts = [w && `${w}승`, l && `${l}패`, p && `${p}푸시`].filter(Boolean).join(' ');
    return `스플릿 ${r.hands.length}핸드 (${parts})${ins} ${tail}`;
  }
  const h = r.hands[0];
  let label: string;
  switch (h.result) {
    case 'blackjack':
      label = '블랙잭!';
      break;
    case 'win':
      label = `${h.doubled ? '더블 ' : ''}${dealerBust ? '승리 · 딜러 버스트' : '승리'}`;
      break;
    case 'push':
      label = handIsBlackjack(h) ? '블랙잭 푸시' : '푸시';
      break;
    case 'bust':
      label = h.doubled ? '더블 버스트' : '버스트';
      break;
    case 'surrender':
      label = '서렌더';
      break;
    default:
      label = r.dealerBlackjack ? '딜러 블랙잭' : h.doubled ? '더블 패배' : '패배';
  }
  return `${label}${ins} ${tail}`;
}

/* ------------------------------------------------------------------ */
/* Basic strategy (6 decks, S17, DAS, late surrender)                  */
/* ------------------------------------------------------------------ */

export interface Advice {
  action: PlayerAction;
  /** Short Korean explanation, e.g. '하드 16 vs 10 — 서렌더'. */
  reason: string;
}

type Code = 'H' | 'S' | 'D' | 'Ds' | 'P' | 'Rh';
// dealer up-card index: 2..10, A(11) → columns 0..9
const col = (up: number) => (up === 1 ? 9 : up - 2);

const HARD: Record<number, string> = {
  // 2  3  4  5  6  7  8  9  10 A
  8: 'H H H H H H H H H H',
  9: 'H D D D D H H H H H',
  10: 'D D D D D D D D H H',
  11: 'D D D D D D D D D H',
  12: 'H H S S S H H H H H',
  13: 'S S S S S H H H H H',
  14: 'S S S S S H H H H H',
  15: 'S S S S S H H H Rh H',
  16: 'S S S S S H H Rh Rh Rh',
  17: 'S S S S S S S S S S',
};
const SOFT: Record<number, string> = {
  13: 'H H H D D H H H H H',
  14: 'H H H D D H H H H H',
  15: 'H H D D D H H H H H',
  16: 'H H D D D H H H H H',
  17: 'H D D D D H H H H H',
  18: 'S Ds Ds Ds Ds S S H H H',
  19: 'S S S S S S S S S S',
};
const PAIR: Record<number, string> = {
  // P = split, otherwise fall through to the hard/soft table
  1: 'P P P P P P P P P P',
  2: 'P P P P P P H H H H',
  3: 'P P P P P P H H H H',
  4: 'H H H P P H H H H H',
  6: 'P P P P P H H H H H',
  7: 'P P P P P P H H H H',
  8: 'P P P P P P P P P P',
  9: 'P P P P P S P P S S',
};

const cell = (row: string, up: number) => row.split(' ')[col(up)] as Code;

export function basicStrategy(
  cards: readonly (StdCard | Dealt)[],
  dealerUp: StdCard,
  allow: { double: boolean; split: boolean; surrender: boolean },
): Advice {
  const cs = cards.map((x) => ('c' in x ? x.c : x));
  const up = cardValue(dealerUp);
  const upName = up === 1 ? 'A' : String(up);
  const t = handTotal(cs);

  if (allow.split && cs.length === 2 && cardValue(cs[0]) === cardValue(cs[1])) {
    const v = cardValue(cs[0]);
    const row = PAIR[v];
    if (row && cell(row, up) === 'P') {
      const n = v === 1 ? 'A' : String(v);
      return { action: 'split', reason: `${n}·${n} 페어 vs ${upName} — 스플릿` };
    }
  }

  let code: Code;
  let kind: string;
  if (t.soft && t.total <= 21) {
    kind = `소프트 ${t.total}`;
    code = t.total >= 19 ? 'S' : cell(SOFT[Math.max(13, t.total)], up);
  } else {
    kind = `하드 ${t.total}`;
    code = t.total >= 17 ? 'S' : t.total <= 8 ? 'H' : cell(HARD[t.total], up);
  }

  let action: PlayerAction;
  switch (code) {
    case 'S':
      action = 'stand';
      break;
    case 'D':
      action = allow.double ? 'double' : 'hit';
      break;
    case 'Ds':
      action = allow.double ? 'double' : 'stand';
      break;
    case 'Rh':
      action = allow.surrender ? 'surrender' : 'hit';
      break;
    default:
      action = 'hit';
  }
  const verb = { hit: '히트', stand: '스탠드', double: '더블', split: '스플릿', surrender: '서렌더' }[action];
  return { action, reason: `${kind} vs ${upName} — ${verb}` };
}

/** Advice for the current state's active hand, or null when there is no decision to make. */
export function adviseCurrent(s: GameState): Advice | null {
  const r = s.round;
  if (!r || r.phase !== 'player') return null;
  const h = r.hands[r.active];
  if (!h || h.done) return null;
  const l = legalActions(s);
  return basicStrategy(h.cards, upCard(r), { double: l.double, split: l.split, surrender: l.surrender });
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isHalf = (x: unknown): x is number => isNum(x) && x >= 0 && Number.isInteger(x * 2);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function isCard(x: unknown): x is StdCard {
  return (
    isObj(x) &&
    x.kind === 'std' &&
    SUITS.includes(x.suit as Suit) &&
    isNum(x.rank) &&
    Number.isInteger(x.rank) &&
    x.rank >= 1 &&
    x.rank <= 13
  );
}

function isDealt(x: unknown): x is Dealt {
  return isObj(x) && isCard(x.c) && isNum(x.seq);
}

function isHand(x: unknown): x is Hand {
  return (
    isObj(x) &&
    Array.isArray(x.cards) &&
    x.cards.length >= 1 &&
    x.cards.every(isDealt) &&
    isHalf(x.bet) &&
    typeof x.doubled === 'boolean' &&
    typeof x.split === 'boolean' &&
    typeof x.splitAces === 'boolean' &&
    typeof x.surrendered === 'boolean' &&
    typeof x.done === 'boolean' &&
    isHalf(x.payout) &&
    (x.result === null || (typeof x.result === 'string' && x.result in RESULT_LABEL))
  );
}

function isRound(x: unknown): x is Round {
  if (!isObj(x)) return false;
  if (!['insurance', 'player', 'settled'].includes(x.phase as string)) return false;
  if (!Array.isArray(x.dealer) || x.dealer.length < 2 || !x.dealer.every(isDealt)) return false;
  if (!Array.isArray(x.hands) || x.hands.length < 1 || x.hands.length > MAX_HANDS || !x.hands.every(isHand)) return false;
  if (!isNum(x.active) || x.active < 0 || x.active >= x.hands.length) return false;
  if (!isHalf(x.baseBet) || !isHalf(x.insurance) || !isNum(x.id) || !isNum(x.seq)) return false;
  if (!(x.holeSeq === null || isNum(x.holeSeq))) return false;
  if (typeof x.peeked !== 'boolean' || typeof x.dealerBlackjack !== 'boolean') return false;
  if (typeof x.insuranceOffered !== 'boolean' || typeof x.reshuffled !== 'boolean') return false;
  if (x.phase === 'settled') {
    const res = x.result;
    if (!isObj(res) || !isNum(res.net) || typeof res.summary !== 'string') return false;
  } else if (x.result !== null) return false;
  if (x.phase === 'player' && (x.hands as Hand[])[x.active as number].done) return false;
  return true;
}

/** Validate a saved session; returns null when it is unusable. */
export function parseSaved(x: unknown): GameState | null {
  try {
    if (!isObj(x) || x.v !== 1) return null;
    if (!isHalf(x.bankroll) || !isHalf(x.pendingBet) || !isHalf(x.lastBet) || !isNum(x.nextId)) return null;
    if (x.pendingBet > x.bankroll) return null;
    const shoe = x.shoe;
    if (!isObj(shoe) || !Array.isArray(shoe.cards) || !shoe.cards.every(isCard) || !isNum(shoe.size) || !isNum(shoe.cut))
      return null;
    if (!(x.round === null || isRound(x.round))) return null;
    if (!Array.isArray(x.history)) return null;
    const history = (x.history as unknown[])
      .filter((h): h is HistoryEntry => isObj(h) && isNum(h.id) && isNum(h.net) && isNum(h.bet) && typeof h.label === 'string')
      .slice(0, HISTORY_LIMIT);
    const st = isObj(x.stats) ? x.stats : {};
    const num = (k: string, d: number) => (isNum(st[k]) ? (st[k] as number) : d);
    const bankroll = x.bankroll as number;
    const stats: Stats = {
      rounds: num('rounds', 0),
      wins: num('wins', 0),
      losses: num('losses', 0),
      pushes: num('pushes', 0),
      blackjacks: num('blackjacks', 0),
      net: num('net', 0),
      rebuys: num('rebuys', 0),
      peak: num('peak', bankroll),
      biggestWin: num('biggestWin', 0),
    };
    return {
      v: 1,
      bankroll,
      pendingBet: x.pendingBet as number,
      lastBet: x.lastBet as number,
      shoe: shoe as unknown as Shoe,
      round: x.round as Round | null,
      history,
      stats,
      nextId: x.nextId as number,
    };
  } catch {
    return null;
  }
}
