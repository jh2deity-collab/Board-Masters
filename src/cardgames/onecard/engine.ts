/*
 * 원카드 rules engine — pure, immutable, UI-free.
 *
 * Ruleset (mirrored in the in-game rules dialog):
 *  - 54 cards (52 + 흑백 조커 + 컬러 조커), 2–4 players, 7 cards each. A random player starts.
 *    The first face-up card has no effect (a joker is buried back into the deck and another is turned).
 *  - Play a card of the current suit or the top card's rank. A joker can be played on anything;
 *    after a joker the suit is free (any card may follow).
 *  - 같은 숫자 연속 내기: after playing a standard card you may keep playing cards of the same rank in the
 *    same turn (the last one sets the suit). Effects add up: attacks stack, each J skips one more player,
 *    each Q flips the direction, K gives one extra turn, the last 7 names the suit. Jokers never chain.
 *    The turn passes when you stop (endChain) or run out of that rank.
 *  - If you can't (or won't) play, draw one card and your turn ends.
 *  - Attack cards: 2(+2) · A(+3) · ♠A(+5) · 흑백 조커(+5) · 컬러 조커(+7). They stack.
 *    Under attack you may only play an attack card whose power is ≥ the top card's power and that
 *    matches the current suit or rank (a joker always defends; nothing beats the 컬러 조커).
 *    Otherwise you draw the whole stack and your turn ends.
 *  - J skips the next player. Q reverses direction (with two players left it works like J — you play again).
 *    K gives you another turn. 7 lets you name the next suit. Specials only apply when not under attack.
 *  - Going down to one card opens a '원카드' call: the player must declare it before anyone else calls it,
 *    or draw 1 penalty card.
 *  - Holding 20 or more cards is bankruptcy (파산): that player is out and their cards go back under the deck.
 *  - First to empty their hand wins. If a human player goes bankrupt the game ends for them (loss).
 *    If only one player is left, they win. Safety cap: after 600 turns the fewest cards wins.
 *  - When the draw pile runs out, the discard pile (except the top card) is shuffled into a new draw pile.
 */
import { createDeck, shuffle, cardKey, rankLabel, SUIT_NAME } from '../shared/types.ts';
import type { PlayingCardData, Rank, Suit } from '../shared/types.ts';

export type Card = PlayingCardData;

export const HAND_SIZE = 7;
export const BANKRUPT_LIMIT = 20;
export const CALL_PENALTY = 1;
export const TURN_CAP = 600;
export const DECK_SIZE = 54;

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

export interface OCPlayer {
  name: string;
  human: boolean;
  hand: Card[];
  out: boolean;
}

export type OCLogKind = 'play' | 'attack' | 'special' | 'draw' | 'hit' | 'call' | 'penalty' | 'out' | 'win' | 'info';

export interface OCLog {
  turn: number;
  seat: number;
  kind: OCLogKind;
  text: string;
}

export interface OCLastAction {
  seq: number;
  seat: number;
  kind: 'play' | 'draw' | 'penalty' | 'deal';
  card?: Card;
  /** Keys of the cards drawn (for highlighting the human's new cards). */
  drawn?: string[];
  count?: number;
}

/** A same-rank run in progress: `seat` may keep playing cards of `rank`, or stop. */
export interface OCChain {
  seat: number;
  rank: Rank;
  /** Cards of the run played so far. */
  count: number;
}

/**
 * Public inferences about a seat's hand (what any attentive player at the table could know).
 * `lack[x] = k`: the seat was seen to have no card of suit x ('JK' = no joker) and has received
 * k unknown cards since. `named`: the suit they last chose with a 7 (they probably hold it).
 */
export interface OCIntel {
  lack: Partial<Record<Suit | 'JK', number>>;
  named: Suit | null;
}

export interface OCState {
  v: 1;
  id: string;
  players: OCPlayer[];
  draw: Card[];
  /** Discard pile, last element is the top card. */
  discard: Card[];
  /** Current suit to follow; null = free (after a joker). */
  suit: Suit | null;
  /** Accumulated attack waiting on the current player. */
  attack: number;
  current: number;
  direction: 1 | -1;
  /** Number of turn actions taken so far (plays + draws). */
  turn: number;
  /** Seat that just went to one card and has not been resolved yet. */
  pendingCall: number | null;
  over: boolean;
  winner: number | null;
  endReason: string;
  log: OCLog[];
  /** Suits each seat was seen to lack (drew on a normal turn). Public information, used by strong AIs. */
  voids: Suit[][];
  seq: number;
  last: OCLastAction | null;
  reshuffles: number;
  /** Same-rank run in progress (the turn stays with `chain.seat`). */
  chain: OCChain | null;
  intel: OCIntel[];
}

/* ------------------------------------------------------------------ */
/* Card helpers                                                         */
/* ------------------------------------------------------------------ */

export function attackPower(c: Card): number {
  if (c.kind === 'joker') return c.color === 'red' ? 7 : 5;
  if (c.rank === 1) return c.suit === 'S' ? 5 : 3;
  if (c.rank === 2) return 2;
  return 0;
}

export const isAttack = (c: Card) => attackPower(c) > 0;
export const sameCard = (a: Card, b: Card) => cardKey(a) === cardKey(b);

export function cardShort(c: Card): string {
  if (c.kind === 'joker') return c.color === 'red' ? '컬러 조커' : '흑백 조커';
  return `${SUIT_SYMBOL[c.suit]}${rankLabel(c.rank)}`;
}

export const topCard = (s: OCState): Card => s.discard[s.discard.length - 1];

export const activeSeats = (s: OCState): number[] =>
  s.players.map((_, i) => i).filter((i) => !s.players[i].out);

/** Seat that follows `from` in the current direction (skipping bankrupt players). */
export function nextSeat(s: OCState, from: number = s.current, steps = 1, dir: 1 | -1 = s.direction): number {
  const n = s.players.length;
  let seat = from;
  for (let k = 0; k < steps; k++) {
    let guard = 0;
    do {
      seat = (seat + dir + n) % n;
      guard++;
    } while (s.players[seat].out && guard <= n);
  }
  return seat;
}

/** Whether `card` may be played right now (ignores whose turn it is). */
export function canPlayCard(s: OCState, card: Card): boolean {
  if (s.chain) return card.kind === 'std' && card.rank === s.chain.rank;
  const top = topCard(s);
  const matches = () => {
    if (card.kind === 'joker') return true;
    if (s.suit === null) return true;
    if (card.suit === s.suit) return true;
    return top.kind === 'std' && top.rank === card.rank;
  };
  if (s.attack > 0) {
    const p = attackPower(card);
    if (p === 0 || p < attackPower(top)) return false;
    return matches();
  }
  return matches();
}

/** Hand indices the seat may play now (empty if it's not their turn or a call is pending). */
export function legalPlays(s: OCState, seat: number): number[] {
  if (s.over || s.pendingCall !== null || s.current !== seat) return [];
  const hand = s.players[seat].hand;
  const out: number[] = [];
  hand.forEach((c, i) => {
    if (canPlayCard(s, c)) out.push(i);
  });
  return out;
}

/** The seat may stop a same-rank run now. */
export const canEndChain = (s: OCState, seat: number) =>
  !s.over && s.pendingCall === null && s.chain !== null && s.chain.seat === seat && s.current === seat;

/** How many seats the turn moves on after a finished play / run of `count` cards like `card`. */
function advanceAfter(s: OCState, card: Card, count: number): number {
  if (card.kind !== 'std' || attackPower(card) > 0) return 1;
  const two = activeSeats(s).length === 2;
  if (card.rank === 11) return two ? 0 : 1 + count;
  if (card.rank === 12) return two ? 0 : 1;
  if (card.rank === 13) return 0;
  return 1;
}

const emptyIntel = (): OCIntel => ({ lack: {}, named: null });

/** Record that `seat` received `n` unknown cards. */
function received(s: OCState, seat: number, n: number) {
  if (n <= 0) return;
  const lack = s.intel[seat].lack;
  for (const k of Object.keys(lack) as (Suit | 'JK')[]) lack[k] = (lack[k] ?? 0) + n;
}

/* ------------------------------------------------------------------ */
/* Setup                                                                */
/* ------------------------------------------------------------------ */

export interface NewGameOptions {
  players: { name: string; human: boolean }[];
  rng?: () => number;
  /** Force the starting seat (tests); random otherwise. */
  starter?: number;
  /** Pre-ordered deck (tests). Dealt from the end. */
  deck?: Card[];
}

/** Structural copy — cards and log entries are never mutated, so they can be shared. */
const clone = (s: OCState): OCState => ({
  ...s,
  players: s.players.map((p) => ({ ...p, hand: p.hand.slice() })),
  draw: s.draw.slice(),
  discard: s.discard.slice(),
  log: s.log.slice(),
  voids: s.voids.map((v) => v.slice()),
  last: s.last ? { ...s.last } : null,
  chain: s.chain ? { ...s.chain } : null,
  intel: s.intel.map((x) => ({ lack: { ...x.lack }, named: x.named })),
});

export function newGame(opts: NewGameOptions): OCState {
  const rng = opts.rng ?? Math.random;
  if (opts.players.length < 2 || opts.players.length > 4) throw new Error('원카드는 2–4명이 필요합니다');
  const deck = opts.deck ? opts.deck.slice() : shuffle(createDeck(true), rng);
  const players: OCPlayer[] = opts.players.map((p) => ({ name: p.name, human: p.human, hand: [], out: false }));
  for (let r = 0; r < HAND_SIZE; r++) for (const p of players) p.hand.push(deck.pop()!);
  // First card: bury jokers back into the deck
  let first = deck.pop()!;
  let guard = 0;
  while (first.kind === 'joker' && guard++ < 10) {
    deck.splice(Math.floor(rng() * deck.length), 0, first);
    first = deck.pop()!;
  }
  const starter = opts.starter ?? Math.floor(rng() * players.length);
  const s: OCState = {
    v: 1,
    id: `${Date.now().toString(36)}-${Math.floor(rng() * 1e9).toString(36)}`,
    players,
    draw: deck,
    discard: [first],
    suit: first.kind === 'std' ? first.suit : null,
    attack: 0,
    current: starter,
    direction: 1,
    turn: 0,
    pendingCall: null,
    over: false,
    winner: null,
    endReason: '',
    log: [],
    voids: players.map(() => []),
    seq: 1,
    last: { seq: 1, seat: -1, kind: 'deal' },
    reshuffles: 0,
    chain: null,
    intel: players.map(emptyIntel),
  };
  s.log.push({ turn: 0, seat: -1, kind: 'info', text: `첫 카드 ${cardShort(first)} · ${players[starter].name}부터 시작` });
  return s;
}

/* ------------------------------------------------------------------ */
/* Internal mutators (operate on a clone)                               */
/* ------------------------------------------------------------------ */

function log(s: OCState, seat: number, kind: OCLogKind, text: string) {
  s.log.push({ turn: s.turn, seat, kind, text });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}

function takeCards(s: OCState, n: number, rng: () => number): Card[] {
  const got: Card[] = [];
  for (let i = 0; i < n; i++) {
    if (s.draw.length === 0) {
      if (s.discard.length <= 1) break;
      const top = s.discard.pop()!;
      s.draw = shuffle(s.discard, rng);
      s.discard = [top];
      s.reshuffles++;
      log(s, -1, 'info', '버린 카드를 섞어 새 더미를 만들었습니다');
    }
    got.push(s.draw.pop()!);
  }
  return got;
}

function finish(s: OCState, winner: number | null, reason: string) {
  s.over = true;
  s.winner = winner;
  s.endReason = reason;
  s.pendingCall = null;
  s.attack = 0;
  if (winner !== null) log(s, winner, 'win', reason);
}

function checkBankrupt(s: OCState, seat: number, rng: () => number): boolean {
  const p = s.players[seat];
  if (p.hand.length < BANKRUPT_LIMIT) return false;
  p.out = true;
  const cards = p.hand;
  p.hand = [];
  s.draw = [...shuffle(cards, rng), ...s.draw]; // under the deck
  s.intel[seat] = emptyIntel();
  if (s.chain?.seat === seat) s.chain = null;
  log(s, seat, 'out', `${p.name} 파산 (${cards.length}장)`);
  if (s.pendingCall === seat) s.pendingCall = null;
  const left = activeSeats(s);
  if (p.human) {
    finish(s, null, `${p.name} 파산 — 손패가 ${BANKRUPT_LIMIT}장 이상`);
    if (left.length === 1) s.winner = left[0];
    return true;
  }
  if (left.length === 1) finish(s, left[0], `${s.players[left[0]].name} 승리 — 마지막 생존자`);
  return true;
}

function checkTurnCap(s: OCState) {
  if (s.over || s.turn < TURN_CAP) return;
  const left = activeSeats(s);
  let best = left[0];
  for (const i of left) if (s.players[i].hand.length < s.players[best].hand.length) best = i;
  finish(s, best, `${s.players[best].name} 승리 — ${TURN_CAP}턴 제한, 손패가 가장 적음`);
}

/* ------------------------------------------------------------------ */
/* Actions                                                              */
/* ------------------------------------------------------------------ */

export class OnecardError extends Error {}

/**
 * Play hand[index] for `seat`. `chosenSuit` is used for a 7 (defaults to the 7's own suit).
 */
export function playCard(state: OCState, seat: number, index: number, chosenSuit?: Suit): OCState {
  if (state.over) throw new OnecardError('게임이 끝났습니다');
  if (state.pendingCall !== null) throw new OnecardError('원카드 확인 중입니다');
  if (state.current !== seat) throw new OnecardError('차례가 아닙니다');
  const card = state.players[seat].hand[index];
  if (!card) throw new OnecardError('없는 카드입니다');
  if (!canPlayCard(state, card)) throw new OnecardError('낼 수 없는 카드입니다');

  const s = clone(state);
  const p = s.players[seat];
  const chained = s.chain !== null;
  p.hand.splice(index, 1);
  s.discard.push(card);
  s.turn++;
  s.seq++;
  s.last = { seq: s.seq, seat, kind: 'play', card };
  const intel = s.intel[seat];
  if (card.kind === 'std') {
    s.voids[seat] = s.voids[seat].filter((x) => x !== card.suit);
    delete intel.lack[card.suit];
    if (intel.named === card.suit) intel.named = null;
  } else delete intel.lack.JK;

  const power = attackPower(card);
  const defending = s.attack > 0;
  const two = activeSeats(s).length === 2;

  let text = `${p.name} · ${cardShort(card)}${chained ? ' (연속)' : ''}`;
  let kind: OCLogKind = 'play';

  if (power > 0) {
    s.attack += power;
    s.suit = card.kind === 'joker' ? null : card.suit;
    kind = 'attack';
    text += defending ? (chained ? ` · 누적 +${s.attack}` : ` 반격 · 누적 +${s.attack}`) : ` 공격 +${power}`;
  } else if (card.kind === 'std') {
    s.suit = card.suit;
    if (card.rank === 7) {
      s.suit = chosenSuit ?? card.suit;
      intel.named = s.suit;
      kind = 'special';
      text += ` · 무늬를 ${SUIT_SYMBOL[s.suit]} ${SUIT_NAME[s.suit]}(으)로`;
    } else if (card.rank === 11) {
      kind = 'special';
      text += two ? ' · 건너뛰기 (1:1 — 한 번 더)' : ' · 건너뛰기';
    } else if (card.rank === 12) {
      kind = 'special';
      if (two) {
        text += ' · 방향 전환 (1:1 — 한 번 더)';
      } else {
        s.direction = s.direction === 1 ? -1 : 1;
        text += ' · 방향 전환';
      }
    } else if (card.rank === 13) {
      kind = 'special';
      text += ' · 한 번 더';
    }
  }
  log(s, seat, kind, text);

  if (p.hand.length === 0) {
    s.chain = null;
    finish(s, seat, `${p.name} 승리 — 손패를 모두 냈습니다`);
    return s;
  }
  if (p.hand.length === 1) s.pendingCall = seat;

  const count = (state.chain?.count ?? 0) + 1;
  if (card.kind === 'std' && p.hand.some((h) => h.kind === 'std' && h.rank === card.rank)) {
    // Same rank left in hand: the turn stays here until the run is stopped.
    s.chain = { seat, rank: card.rank, count };
  } else {
    s.chain = null;
    const advance = advanceAfter(s, card, count);
    if (advance > 0) s.current = nextSeat(s, seat, advance);
  }
  checkTurnCap(s);
  return s;
}

/** Stop a same-rank run; the run's combined effect decides who plays next. */
export function endChain(state: OCState, seat: number): OCState {
  if (!canEndChain(state, seat)) throw new OnecardError('연속 내기 중이 아닙니다');
  const s = clone(state);
  const chain = s.chain!;
  s.chain = null;
  s.seq++;
  const advance = advanceAfter(s, topCard(s), chain.count);
  if (advance > 0) s.current = nextSeat(s, seat, advance);
  checkTurnCap(s);
  return s;
}

/** Draw for `seat`: the attack stack if under attack, otherwise one card. Ends the turn. */
export function drawCards(state: OCState, seat: number, rng: () => number = Math.random): OCState {
  if (state.over) throw new OnecardError('게임이 끝났습니다');
  if (state.pendingCall !== null) throw new OnecardError('원카드 확인 중입니다');
  if (state.current !== seat) throw new OnecardError('차례가 아닙니다');
  if (state.chain) throw new OnecardError('연속 내기 중에는 뽑을 수 없습니다');
  const s = clone(state);
  const p = s.players[seat];
  const attacked = s.attack > 0;
  const n = attacked ? s.attack : 1;
  if (!attacked && s.suit && !s.voids[seat].includes(s.suit)) s.voids[seat].push(s.suit);
  const got = takeCards(s, n, rng);
  p.hand.push(...got);
  // What the table learns: no joker (and on a normal turn nothing of the current suit) before this draw.
  received(s, seat, got.length);
  const lack = s.intel[seat].lack;
  lack.JK = got.length;
  if (!attacked && s.suit) lack[s.suit] = got.length;
  s.turn++;
  s.seq++;
  s.last = { seq: s.seq, seat, kind: 'draw', drawn: got.map(cardKey), count: got.length };
  if (attacked) {
    log(s, seat, 'hit', `${p.name} · 공격을 받아 ${got.length}장`);
    s.attack = 0;
  } else {
    log(s, seat, 'draw', got.length ? `${p.name} · 1장 뽑음` : `${p.name} · 뽑을 카드가 없어 넘김`);
  }
  checkBankrupt(s, seat, rng);
  if (s.over) return s;
  s.current = nextSeat(s, seat, 1);
  checkTurnCap(s);
  return s;
}

/**
 * Resolve a pending 원카드 call. `caller` is the seat that called first:
 *  - the pending player themself → safe
 *  - anyone else → the pending player draws CALL_PENALTY card(s)
 *  - null → nobody noticed; no penalty
 */
export function resolveCall(state: OCState, caller: number | null, rng: () => number = Math.random): OCState {
  if (state.pendingCall === null) throw new OnecardError('원카드 확인 중이 아닙니다');
  const s = clone(state);
  const seat = s.pendingCall!;
  const p = s.players[seat];
  s.pendingCall = null;
  s.seq++;
  if (caller === seat) {
    log(s, seat, 'call', `${p.name} · 원카드!`);
    s.last = null;
  } else if (caller !== null) {
    const got = takeCards(s, CALL_PENALTY, rng);
    p.hand.push(...got);
    received(s, seat, got.length);
    s.last = { seq: s.seq, seat, kind: 'penalty', drawn: got.map(cardKey), count: got.length };
    log(s, seat, 'penalty', `${s.players[caller].name}이(가) 먼저 원카드! · ${p.name} 벌칙 ${got.length}장`);
  } else {
    s.last = null;
  }
  return s;
}

/* ------------------------------------------------------------------ */
/* Persistence                                                          */
/* ------------------------------------------------------------------ */

const SUIT_SET = new Set(['S', 'H', 'D', 'C']);

function isCard(x: unknown): x is Card {
  if (!x || typeof x !== 'object') return false;
  const c = x as Record<string, unknown>;
  if (c.kind === 'joker') return c.color === 'black' || c.color === 'red';
  return c.kind === 'std' && SUIT_SET.has(c.suit as string) && Number.isInteger(c.rank) && (c.rank as number) >= 1 && (c.rank as number) <= 13;
}

function validIntel(x: unknown): x is OCIntel {
  if (!x || typeof x !== 'object') return false;
  const o = x as OCIntel;
  if (!o.lack || typeof o.lack !== 'object') return false;
  for (const [k, v] of Object.entries(o.lack)) {
    if (!(SUIT_SET.has(k) || k === 'JK') || !Number.isInteger(v) || (v as number) < 0) return false;
  }
  return o.named === null || SUIT_SET.has(o.named);
}

/**
 * Validates a saved state; returns null for anything malformed.
 * Saves from before 연속 내기 (no `chain` / `intel`) are migrated: no run in progress, no inferences.
 */
export function validateState(x: unknown): OCState | null {
  try {
    if (!x || typeof x !== 'object') return null;
    const raw = x as OCState;
    const s: OCState = {
      ...raw,
      chain: raw.chain ?? null,
      intel: Array.isArray(raw.intel) ? raw.intel : Array.isArray(raw.players) ? raw.players.map(emptyIntel) : [],
    };
    if (s.v !== 1 || typeof s.id !== 'string') return null;
    if (!Array.isArray(s.players) || s.players.length < 2 || s.players.length > 4) return null;
    if (!Array.isArray(s.draw) || !Array.isArray(s.discard) || s.discard.length < 1) return null;
    const keys = new Set<string>();
    const all: unknown[] = [...s.draw, ...s.discard];
    for (const p of s.players) {
      if (!p || typeof p.name !== 'string' || typeof p.human !== 'boolean' || typeof p.out !== 'boolean') return null;
      if (!Array.isArray(p.hand)) return null;
      all.push(...p.hand);
    }
    for (const c of all) {
      if (!isCard(c)) return null;
      keys.add(cardKey(c));
    }
    if (all.length !== DECK_SIZE || keys.size !== DECK_SIZE) return null;
    if (s.suit !== null && !SUIT_SET.has(s.suit)) return null;
    if (!Number.isInteger(s.attack) || s.attack < 0) return null;
    if (!Number.isInteger(s.current) || s.current < 0 || s.current >= s.players.length) return null;
    if (s.direction !== 1 && s.direction !== -1) return null;
    if (!Number.isInteger(s.turn) || !Number.isInteger(s.seq)) return null;
    if (s.pendingCall !== null && !(Number.isInteger(s.pendingCall) && s.pendingCall >= 0 && s.pendingCall < s.players.length)) return null;
    if (typeof s.over !== 'boolean' || !Array.isArray(s.log)) return null;
    if (!Array.isArray(s.voids) || s.voids.length !== s.players.length) return null;
    if (s.players[s.current].out && !s.over) return null;
    if (s.intel.length !== s.players.length || !s.intel.every(validIntel)) return null;
    if (s.chain !== null) {
      const c = s.chain;
      if (typeof c !== 'object' || c.seat !== s.current || !Number.isInteger(c.rank) || c.rank < 1 || c.rank > 13) return null;
      if (!Number.isInteger(c.count) || c.count < 1) return null;
    }
    return s;
  } catch {
    return null;
  }
}
