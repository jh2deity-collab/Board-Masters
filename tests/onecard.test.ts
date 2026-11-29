import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BANKRUPT_LIMIT,
  CALL_PENALTY,
  DECK_SIZE,
  type Card,
  type OCState,
  attackPower,
  canEndChain,
  canPlayCard,
  drawCards,
  endChain,
  legalPlays,
  newGame,
  playCard,
  resolveCall,
  validateState,
} from '../src/cardgames/onecard/engine.ts';
import { aiCatches, aiDeclares, chooseAIMove } from '../src/cardgames/onecard/ai.ts';
import { createDeck, cardKey } from '../src/cardgames/shared/types.ts';
import type { Suit, Rank } from '../src/cardgames/shared/types.ts';

/* ---------------- helpers ---------------- */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const C = (suit: Suit, rank: number): Card => ({ kind: 'std', suit, rank: rank as Rank });
const BJ: Card = { kind: 'joker', color: 'black' };
const RJ: Card = { kind: 'joker', color: 'red' };

/** Build a hand-crafted position. Remaining cards go to the draw pile so the deck stays complete. */
function position(opts: { hands: Card[][]; top: Card; suit?: Suit | null; attack?: number; current?: number; direction?: 1 | -1 }): OCState {
  const base = newGame({ players: opts.hands.map((_, i) => ({ name: `P${i}`, human: false })), starter: 0, rng: mulberry32(1) });
  const used = new Set([...opts.hands.flat(), opts.top].map(cardKey));
  const draw = createDeck(true).filter((c) => !used.has(cardKey(c)));
  return {
    ...base,
    players: opts.hands.map((h, i) => ({ name: `P${i}`, human: false, hand: h.slice(), out: false })),
    draw,
    discard: [opts.top],
    suit: opts.suit === undefined ? (opts.top.kind === 'std' ? opts.top.suit : null) : opts.suit,
    attack: opts.attack ?? 0,
    current: opts.current ?? 0,
    direction: opts.direction ?? 1,
    voids: opts.hands.map(() => []),
  };
}

const idx = (s: OCState, seat: number, c: Card) => s.players[seat].hand.findIndex((x) => cardKey(x) === cardKey(c));
const play = (s: OCState, seat: number, c: Card, suit?: Suit) => playCard(s, seat, idx(s, seat, c), suit);
const total = (s: OCState) => s.draw.length + s.discard.length + s.players.reduce((n, p) => n + p.hand.length, 0);

/** Plays a full AI-only game; returns the final state and the number of actions. */
function simulate(levels: number[], seed: number) {
  const rng = mulberry32(seed);
  let s = newGame({ players: levels.map((_, i) => ({ name: `AI${i}`, human: false })), rng });
  let steps = 0;
  while (!s.over) {
    if (++steps > 5000) throw new Error('game did not terminate');
    if (s.pendingCall !== null) {
      const seat = s.pendingCall;
      let caller: number | null = null;
      if (aiDeclares(levels[seat], rng)) caller = seat;
      else {
        for (let k = 1; k < levels.length; k++) {
          const o = (seat + k) % levels.length;
          if (!s.players[o].out && aiCatches(levels[o], rng)) {
            caller = o;
            break;
          }
        }
      }
      s = resolveCall(s, caller, rng);
    } else {
      const seat = s.current;
      const m = chooseAIMove(s, seat, levels[seat], rng);
      if (s.chain) assert.notEqual(m.type, 'draw', 'no drawing in the middle of a run');
      else assert.notEqual(m.type, 'pass', 'pass only ends a run');
      s = m.type === 'play' ? playCard(s, seat, m.index, m.suit) : m.type === 'pass' ? endChain(s, seat) : drawCards(s, seat, rng);
    }
    assert.equal(total(s), DECK_SIZE, 'card count must be preserved');
  }
  return { s, steps };
}

/* ---------------- setup ---------------- */

test('new game deals 7 each, 54 cards in play, first card is not a joker', () => {
  for (let seed = 1; seed < 50; seed++) {
    const s = newGame({ players: [{ name: 'a', human: true }, { name: 'b', human: false }, { name: 'c', human: false }], rng: mulberry32(seed) });
    assert.equal(total(s), DECK_SIZE);
    for (const p of s.players) assert.equal(p.hand.length, 7);
    assert.equal(s.discard.length, 1);
    assert.equal(s.discard[0].kind, 'std');
    assert.ok(validateState(JSON.parse(JSON.stringify(s))));
  }
});

/* ---------------- legal moves ---------------- */

test('legal moves: same suit or same rank; joker on anything; free suit after joker', () => {
  const s = position({ hands: [[C('H', 5), C('S', 9), C('D', 9), BJ, C('C', 3)], [C('C', 4)]], top: C('H', 9) });
  const legal = legalPlays(s, 0).map((i) => s.players[0].hand[i]);
  assert.deepEqual(legal.map(cardKey).sort(), ['D9', 'H5', 'JK-black', 'S9'].sort());
  assert.deepEqual(legalPlays(s, 1), [], 'not their turn');

  const free = position({ hands: [[C('C', 3), C('D', 8)], [C('C', 4)]], top: BJ, suit: null });
  assert.equal(legalPlays(free, 0).length, 2);
});

test('7 changes the suit; next player must follow the chosen suit (or play a 7 / joker)', () => {
  let s = position({ hands: [[C('H', 7), C('H', 3)], [C('S', 4), C('H', 5), C('D', 7), RJ, C('C', 9)]], top: C('H', 9) });
  s = play(s, 0, C('H', 7), 'S');
  assert.equal(s.suit, 'S');
  assert.equal(s.current, 1);
  s = resolveCall(s, 0); // P0 is down to one card
  const legal = legalPlays(s, 1).map((i) => cardKey(s.players[1].hand[i])).sort();
  assert.deepEqual(legal, ['D7', 'JK-red', 'S4'].sort());
});

/* ---------------- attacks ---------------- */

test('attack powers', () => {
  assert.equal(attackPower(C('H', 2)), 2);
  assert.equal(attackPower(C('H', 1)), 3);
  assert.equal(attackPower(C('S', 1)), 5);
  assert.equal(attackPower(BJ), 5);
  assert.equal(attackPower(RJ), 7);
  assert.equal(attackPower(C('S', 13)), 0);
});

test('attack stacks; defence needs equal-or-higher power and a suit/rank match', () => {
  let s = position({
    hands: [
      [C('H', 2), C('C', 10), C('C', 11)],
      [C('D', 2), C('H', 1), C('S', 1), C('C', 2), C('H', 13), BJ],
    ],
    top: C('H', 9),
  });
  s = play(s, 0, C('H', 2));
  assert.equal(s.attack, 2);
  assert.equal(s.current, 1);
  const defs = legalPlays(s, 1).map((i) => cardKey(s.players[1].hand[i])).sort();
  // D2/C2 match rank, H1 matches suit (3 ≥ 2), joker always; ♠A doesn't match ♥ or 2; ♥K isn't an attack
  assert.deepEqual(defs, ['C2', 'D2', 'H1', 'JK-black'].sort());

  s = play(s, 1, C('H', 1));
  assert.equal(s.attack, 5);
  assert.equal(s.current, 1, 'still holding ♠A: may run on');
  s = endChain(s, 1);
  assert.equal(s.current, 0);
  // P0 can't defend an A(3) with clubs → must draw 5
  assert.deepEqual(legalPlays(s, 0), []);
  const before = s.players[0].hand.length;
  s = drawCards(s, 0);
  assert.equal(s.players[0].hand.length, before + 5);
  assert.equal(s.attack, 0);
  assert.equal(s.current, 1);
});

test('2 cannot defend an A; ♠A defends an A; color joker cannot be beaten', () => {
  const s = position({ hands: [[C('H', 2), C('S', 1), BJ], [C('C', 5)]], top: C('H', 1), attack: 3 });
  assert.equal(canPlayCard(s, C('H', 2)), false);
  assert.equal(canPlayCard(s, C('S', 1)), true);
  assert.equal(canPlayCard(s, BJ), true);

  const r = position({ hands: [[C('S', 1), BJ, C('H', 2)], [C('C', 5)]], top: RJ, suit: null, attack: 7 });
  assert.deepEqual(legalPlays(r, 0), []);

  const b = position({ hands: [[C('S', 1), C('D', 1), RJ], [C('C', 5)]], top: BJ, suit: null, attack: 5 });
  assert.deepEqual(legalPlays(b, 0).map((i) => cardKey(b.players[0].hand[i])).sort(), ['JK-red', 'S1'].sort());
});

test('specials do not apply while under attack (only attack cards are legal)', () => {
  const s = position({ hands: [[C('H', 7), C('H', 11), C('H', 13), C('H', 12)], [C('C', 5)]], top: C('H', 2), attack: 2 });
  assert.deepEqual(legalPlays(s, 0), []);
});

/* ---------------- J / Q / K ---------------- */

test('1:1 — J, Q and K all give the same player another turn', () => {
  for (const rank of [11, 12, 13]) {
    let s = position({ hands: [[C('H', rank), C('H', 3), C('C', 3)], [C('C', 5), C('C', 6)]], top: C('H', 9) });
    s = play(s, 0, C('H', rank));
    assert.equal(s.current, 0, `rank ${rank}`);
    assert.equal(s.direction, 1);
  }
});

test('multiplayer — J skips the next player, Q reverses, K plays again', () => {
  const hands = () => [[C('H', 11), C('H', 12), C('H', 13), C('H', 3), C('C', 3)], [C('C', 5), C('C', 6)], [C('D', 5), C('D', 6)], [C('S', 5), C('S', 6)]];
  let s = position({ hands: hands(), top: C('H', 9) });
  s = play(s, 0, C('H', 11));
  assert.equal(s.current, 2, 'J skips seat 1');

  s = position({ hands: hands(), top: C('H', 9) });
  s = play(s, 0, C('H', 12));
  assert.equal(s.direction, -1);
  assert.equal(s.current, 3, 'Q reverses: seat 3 is next');
  // and the turn order keeps going backwards
  s = drawCards(s, 3);
  assert.equal(s.current, 2);

  s = position({ hands: hands(), top: C('H', 9) });
  s = play(s, 0, C('H', 13));
  assert.equal(s.current, 0, 'K: one more turn');
});

/* ---------------- 같은 숫자 연속 내기 ---------------- */

test('same-rank run: the turn stays until the player stops; the last card sets the suit', () => {
  let s = position({ hands: [[C('H', 5), C('S', 5), C('C', 5), C('D', 9)], [C('C', 6), C('C', 7)]], top: C('H', 9) });
  s = play(s, 0, C('H', 5));
  assert.deepEqual(s.chain, { seat: 0, rank: 5, count: 1 });
  assert.equal(s.current, 0);
  // only 5s are playable now, and drawing is not allowed
  assert.deepEqual(legalPlays(s, 0).map((i) => cardKey(s.players[0].hand[i])).sort(), ['C5', 'S5']);
  assert.throws(() => drawCards(s, 0));
  s = play(s, 0, C('S', 5));
  assert.equal(s.suit, 'S');
  assert.equal(canEndChain(s, 0), true);
  s = endChain(s, 0);
  assert.equal(s.chain, null);
  assert.equal(s.current, 1);
  assert.throws(() => endChain(s, 1));
  // running out of the rank ends the run by itself
  let t = position({ hands: [[C('H', 5), C('S', 5), C('D', 9)], [C('C', 6)]], top: C('H', 9) });
  t = play(play(t, 0, C('H', 5)), 0, C('S', 5));
  assert.equal(t.chain, null);
  assert.equal(t.current, 1);
});

test('same-rank run: attacks add up and J skips one more player per card', () => {
  let s = position({ hands: [[C('H', 2), C('S', 2), C('D', 9)], [C('C', 6), C('C', 8)]], top: C('H', 9) });
  s = play(play(s, 0, C('H', 2)), 0, C('S', 2));
  assert.equal(s.attack, 4);
  assert.equal(s.current, 1);

  // under attack: a run of the defending rank stacks on, regardless of power order
  let d = position({ hands: [[C('H', 1), C('S', 1), C('D', 9)], [C('C', 6)]], top: C('S', 2), attack: 2 });
  d = play(play(d, 0, C('S', 1)), 0, C('H', 1));
  assert.equal(d.attack, 2 + 5 + 3);

  const four = () => [[C('H', 11), C('S', 11), C('D', 9)], [C('C', 5), C('C', 6)], [C('D', 5), C('D', 6)], [C('S', 5), C('S', 6)]];
  let j = position({ hands: four(), top: C('H', 9) });
  j = play(play(j, 0, C('H', 11)), 0, C('S', 11));
  assert.equal(j.current, 3, 'two Js skip seats 1 and 2');

  // 1:1 — a J alone already gives another turn
  let k = position({ hands: [[C('H', 13), C('S', 13), C('D', 9)], [C('C', 5)]], top: C('H', 9) });
  k = endChain(play(k, 0, C('H', 13)), 0);
  assert.equal(k.current, 0);
  assert.equal(k.chain, null);

  // jokers never chain
  const jk = play(position({ hands: [[BJ, RJ, C('D', 9)], [C('C', 5)]], top: C('H', 9) }), 0, BJ);
  assert.equal(jk.chain, null);
  assert.equal(jk.current, 1);
});

test('public intel: draws reveal a missing suit / joker, playing the suit clears it, 7 names a suit', () => {
  let s = position({ hands: [[C('C', 3), C('C', 4)], [C('H', 4), C('D', 5), C('D', 6)]], top: C('H', 9) });
  s = drawCards(s, 0);
  assert.deepEqual(s.intel[0].lack, { H: 1, JK: 1 });
  s = drawCards(s, 1, mulberry32(3));
  assert.equal(s.intel[1].lack.H, 1);
  const t = position({ hands: [[C('H', 7), C('C', 4), C('C', 5)], [C('C', 6)]], top: C('H', 9) });
  const n = play(t, 0, C('H', 7), 'C');
  assert.equal(n.intel[0].named, 'C');
  assert.equal(n.current, 1);
  assert.equal(play({ ...n, current: 0 }, 0, C('C', 4)).intel[0].named, null);
});

/* ---------------- 원카드 call ---------------- */

test('원카드: declaring is safe; being called first costs a penalty card; nobody → no penalty', () => {
  const make = () => position({ hands: [[C('H', 3), C('H', 4)], [C('C', 5), C('C', 6)]], top: C('H', 9) });
  let s = play(make(), 0, C('H', 3));
  assert.equal(s.pendingCall, 0);
  assert.deepEqual(legalPlays(s, 1), [], 'game waits for the call');
  assert.throws(() => drawCards(s, 1));

  const safe = resolveCall(s, 0);
  assert.equal(safe.pendingCall, null);
  assert.equal(safe.players[0].hand.length, 1);

  const caught = resolveCall(s, 1);
  assert.equal(caught.players[0].hand.length, 1 + CALL_PENALTY);
  assert.equal(caught.current, 1);

  const missed = resolveCall(s, null);
  assert.equal(missed.players[0].hand.length, 1);
});

test('emptying the hand wins immediately (even with an attack card)', () => {
  let s = position({ hands: [[C('H', 2)], [C('C', 5)]], top: C('H', 9) });
  s = play(s, 0, C('H', 2));
  assert.equal(s.over, true);
  assert.equal(s.winner, 0);
  assert.equal(s.pendingCall, null);
});

/* ---------------- bankruptcy ---------------- */

test('bankrupt at 20 cards: 1:1 → opponent wins; multiplayer → player is out, cards go back to the deck', () => {
  const big = [C('C', 3), C('C', 4), C('C', 5), C('C', 6), C('C', 8), C('C', 9), C('C', 10), C('C', 11), C('C', 12), C('C', 13), C('D', 3), C('D', 4), C('D', 5), C('D', 6), C('D', 8), C('D', 9), C('D', 10)];
  let s = position({ hands: [big, [C('S', 3), C('S', 4)]], top: C('H', 1), attack: 3 });
  s = drawCards(s, 0);
  assert.equal(s.over, true);
  assert.equal(s.winner, 1);
  assert.equal(s.players[0].out, true);
  assert.equal(total(s), DECK_SIZE);

  let m = position({ hands: [big, [C('S', 3), C('S', 4)], [C('S', 5), C('S', 6)]], top: C('H', 1), attack: 3 });
  m = drawCards(m, 0);
  assert.equal(m.over, false);
  assert.equal(m.players[0].out, true);
  assert.equal(m.players[0].hand.length, 0);
  assert.equal(m.current, 1);
  assert.equal(total(m), DECK_SIZE);
  // seat 0 is skipped from now on
  m = drawCards(m, 1);
  assert.equal(m.current, 2);
  m = drawCards(m, 2);
  assert.equal(m.current, 1);
  assert.ok(BANKRUPT_LIMIT === 20);
});

test('a bankrupt human ends the game as a loss', () => {
  const big = Array.from({ length: 19 }, (_, i) => createDeck(false)[i + 13]);
  let s = position({ hands: [big, [C('S', 3)], [C('S', 5)]], top: C('S', 9) });
  s.players[0].human = true;
  s.suit = 'H';
  s = drawCards(s, 0);
  assert.equal(s.over, true);
  assert.notEqual(s.winner, 0);
});

/* ---------------- reshuffle ---------------- */

test('empty draw pile: discard pile (minus top) is reshuffled into a new draw pile', () => {
  let s = position({ hands: [[C('C', 3)], [C('C', 5)]], top: C('H', 9), attack: 5 });
  const rest = s.draw;
  s = { ...s, draw: rest.slice(0, 2), discard: [...rest.slice(2), C('H', 9)] };
  assert.equal(total(s), DECK_SIZE);
  s = drawCards(s, 0, mulberry32(3));
  assert.equal(s.players[0].hand.length, 6);
  assert.equal(s.discard.length, 1);
  assert.equal(cardKey(s.discard[0]), 'H9', 'top card stays');
  assert.equal(s.reshuffles, 1);
  assert.equal(total(s), DECK_SIZE);
});

/* ---------------- persistence ---------------- */

test('validateState rejects malformed sessions', () => {
  const s = newGame({ players: [{ name: 'a', human: true }, { name: 'b', human: false }], rng: mulberry32(9) });
  assert.ok(validateState(JSON.parse(JSON.stringify(s))));
  assert.equal(validateState(null), null);
  assert.equal(validateState({ v: 1 }), null);
  const dup = JSON.parse(JSON.stringify(s));
  dup.players[0].hand[0] = dup.players[1].hand[0];
  assert.equal(validateState(dup), null);
  const bad = JSON.parse(JSON.stringify(s));
  bad.current = 7;
  assert.equal(validateState(bad), null);
  const badChain = JSON.parse(JSON.stringify(s));
  badChain.chain = { seat: (s.current + 1) % 2, rank: 5, count: 1 };
  assert.equal(validateState(badChain), null);
  const badIntel = JSON.parse(JSON.stringify(s));
  badIntel.intel[0].lack = { X: 1 };
  assert.equal(validateState(badIntel), null);
});

test('saves from before same-rank runs (no chain / intel) are migrated', () => {
  const s = newGame({ players: [{ name: 'a', human: true }, { name: 'b', human: false }], rng: mulberry32(4) });
  const old = JSON.parse(JSON.stringify(s));
  delete old.chain;
  delete old.intel;
  const m = validateState(old);
  assert.ok(m);
  assert.equal(m!.chain, null);
  assert.deepEqual(m!.intel, [{ lack: {}, named: null }, { lack: {}, named: null }]);
  // and the migrated state plays on
  const seat = m!.current;
  assert.ok(drawCards(m!, seat));
});

/* ---------------- AI ---------------- */

test('AI moves are always legal and full AI games always terminate (2–4 players, all levels)', () => {
  let games = 0;
  for (let seed = 1; seed <= 240; seed++) {
    const n = 2 + (seed % 3);
    // Lv.4–5 (Monte Carlo) are slower, so they sit in every 8th game only
    const levels = Array.from({ length: n }, (_, i) => (seed % 8 === 0 && i === 0 ? 3 + ((seed / 8) % 2) : (seed + i) % 3));
    const { s } = simulate(levels, seed);
    assert.equal(s.over, true);
    assert.ok(s.winner !== null);
    games++;
  }
  assert.equal(games, 240);
});

test('expert AI saves the color joker when a plain card works, and uses a finishing chain', () => {
  const s = position({ hands: [[RJ, C('H', 4), C('C', 8), C('D', 9)], [C('C', 5), C('C', 6), C('S', 3), C('S', 4), C('S', 5), C('S', 6)]], top: C('H', 9) });
  const m = chooseAIMove(s, 0, 4, mulberry32(2));
  assert.equal(m.type, 'play');
  if (m.type === 'play') assert.notEqual(s.players[0].hand[m.index].kind, 'joker');

  // K then the last card wins this turn
  const f = position({ hands: [[C('C', 4), C('H', 13)], [C('C', 5), C('C', 6), C('S', 3)]], top: C('H', 9) });
  const fm = chooseAIMove(f, 0, 4, mulberry32(2));
  assert.equal(fm.type === 'play' && cardKey(f.players[0].hand[fm.index]), 'H13');
});

function winRate(level: number, vs: number, games: number, seed0: number) {
  let wins = 0;
  for (let g = 0; g < games; g++) {
    // alternate seats so starting position doesn't matter
    const strongSeat = g % 2;
    const levels = strongSeat === 0 ? [level, vs] : [vs, level];
    const { s } = simulate(levels, seed0 + g);
    if (s.winner === strongSeat) wins++;
  }
  return wins / games;
}

// Large-sample ladder numbers (2000+ games per pairing, 1:1 and 4 players) come from an offline
// simulation harness; this keeps a quick sanity check of the ordering in the test suite.
test('stronger levels beat weaker ones (1:1, quick check)', () => {
  const rates: string[] = [];
  for (const [a, b, n] of [
    [1, 0, 400],
    [2, 0, 400],
    [2, 1, 600],
    [3, 0, 60],
  ] as const) {
    const r = winRate(a, b, n, 10_000 * (a + 1) + b);
    rates.push(`Lv.${a + 1} vs Lv.${b + 1}: ${(r * 100).toFixed(1)}%`);
    assert.ok(r > 0.5, `Lv.${a + 1} should beat Lv.${b + 1} (got ${r})`);
  }
  console.log(rates.join(' | '));
});
