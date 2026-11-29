import test from 'node:test';
import assert from 'node:assert/strict';

import {
  act,
  addChip,
  adviseCurrent,
  basicStrategy,
  countInfo,
  createGame,
  deal,
  freshShoe,
  handTotal,
  hiLo,
  isBroke,
  isNatural,
  legalActions,
  needsShuffle,
  parseSaved,
  rebet,
  rebuy,
  resolveInsurance,
  totalLabel,
  MAX_BET,
  MIN_BET,
  type GameState,
  type StdCard,
} from '../src/cardgames/blackjack/engine.ts';

/* helpers ----------------------------------------------------------- */

const SUIT = ['S', 'H', 'D', 'C'] as const;
let k = 0;
const c = (rank: number): StdCard => ({ kind: 'std', suit: SUIT[k++ % 4], rank: rank as 1 });

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A game whose next cards come out in the given order.
 * Deal order is player, dealer up, player, dealer hole, then hits.
 */
function rigged(order: number[], bet = 100, bankroll = 1000): GameState {
  const s = createGame(seeded(1), bankroll);
  const filler = Array.from({ length: 150 }, () => c(9));
  // the shoe pops from the end
  s.shoe = { cards: [...filler, ...order.map(c).reverse()], size: 312, cut: 10 };
  s.pendingBet = bet;
  return s;
}

/* totals ------------------------------------------------------------ */

test('hand totals with soft aces', () => {
  assert.deepEqual(handTotal([c(1), c(6)]), { total: 17, hard: 7, soft: true, bust: false });
  assert.equal(totalLabel([c(1), c(6)]), '7 / 17');
  assert.equal(totalLabel([c(1), c(6)], true), '17');
  assert.deepEqual(handTotal([c(1), c(6), c(10)]), { total: 17, hard: 17, soft: false, bust: false });
  assert.equal(handTotal([c(1), c(1)]).total, 12);
  assert.equal(handTotal([c(1), c(1), c(9)]).total, 21);
  assert.equal(handTotal([c(1), c(1), c(1), c(1), c(7)]).total, 21);
  assert.equal(handTotal([c(13), c(12), c(2)]).bust, true);
  assert.equal(totalLabel([c(1), c(10)]), '21');
});

test('blackjack is two cards only, not a three-card 21', () => {
  assert.equal(isNatural([c(1), c(12)]), true);
  assert.equal(isNatural([c(7), c(7), c(7)]), false);
  assert.equal(handTotal([c(7), c(7), c(7)]).total, 21);
});

/* payouts ----------------------------------------------------------- */

test('blackjack pays 3:2', () => {
  const s = deal(rigged([1, 9, 13, 7]), seeded(2));
  const r = s.round!;
  assert.equal(r.phase, 'settled');
  assert.equal(r.hands[0].result, 'blackjack');
  assert.equal(r.result!.net, 150);
  assert.equal(s.bankroll, 1150);
  assert.match(r.result!.summary, /^블랙잭! \+150$/);
});

test('blackjack with odd bet pays half chips', () => {
  const s = deal(rigged([1, 9, 13, 7], 5), seeded(2));
  assert.equal(s.round!.result!.net, 7.5);
  assert.equal(s.bankroll, 1007.5);
});

test('player blackjack vs dealer blackjack pushes', () => {
  let s = deal(rigged([1, 1, 13, 10]), seeded(2));
  assert.equal(s.round!.phase, 'insurance');
  s = resolveInsurance(s, false);
  assert.equal(s.round!.hands[0].result, 'push');
  assert.equal(s.bankroll, 1000);
  assert.equal(s.round!.result!.outcome, 'draw');
});

test('dealer blackjack under a 10 is found by the peek and ends the round at once', () => {
  const s = deal(rigged([7, 10, 7, 1]), seeded(2));
  // dealer peeked with a 10 up and had blackjack: round over at once
  assert.equal(s.round!.phase, 'settled');
  assert.equal(s.round!.dealerBlackjack, true);
  assert.equal(s.bankroll, 900);
  assert.match(s.round!.result!.summary, /딜러 블랙잭/);
});

test('push, win and loss on a plain stand', () => {
  // player 10+8=18, dealer 10+8=18
  let s = act(deal(rigged([10, 10, 8, 8])), 'stand');
  assert.equal(s.round!.hands[0].result, 'push');
  assert.equal(s.bankroll, 1000);
  // player 19 vs dealer 18
  s = act(deal(rigged([10, 10, 9, 8])), 'stand');
  assert.equal(s.round!.hands[0].result, 'win');
  assert.equal(s.bankroll, 1100);
  // player 17 vs dealer 18
  s = act(deal(rigged([10, 10, 7, 8])), 'stand');
  assert.equal(s.round!.hands[0].result, 'lose');
  assert.equal(s.bankroll, 900);
});

test('bust loses even if the dealer busts too', () => {
  // player 10+6 hits 10 → bust; dealer has 10+6 and would bust with the next card
  const s = act(deal(rigged([10, 10, 6, 6, 10, 10])), 'hit');
  assert.equal(s.round!.hands[0].result, 'bust');
  assert.equal(s.round!.dealer.length, 2, 'dealer does not draw when every hand is bust');
  assert.equal(s.bankroll, 900);
  assert.match(s.round!.result!.summary, /^버스트 −100$/);
});

/* dealer S17 ---------------------------------------------------------- */

test('dealer stands on soft 17', () => {
  // dealer A+6 — A up offers insurance first
  let s = deal(rigged([10, 1, 8, 6, 5]));
  s = resolveInsurance(s, false);
  s = act(s, 'stand');
  assert.equal(s.round!.dealer.length, 2);
  assert.equal(handTotal(s.round!.dealer).total, 17);
  assert.equal(s.round!.hands[0].result, 'win');
});

test('dealer hits soft 16 and hard 16', () => {
  // dealer 5 up + A hole = soft 16 → hits a 10 (hard 16) → hits again (9 from the filler) → bust
  let s = act(deal(rigged([10, 5, 8, 1, 10])), 'stand');
  assert.equal(s.round!.dealer.length, 4);
  assert.equal(handTotal(s.round!.dealer.slice(0, 3)).total, 16);
  assert.equal(s.round!.hands[0].result, 'win');
  // dealer 10+6, draws 2 → 18
  s = act(deal(rigged([10, 10, 8, 6, 2])), 'stand');
  assert.equal(handTotal(s.round!.dealer).total, 18);
  assert.equal(s.round!.hands[0].result, 'push');
});

test('dealer keeps drawing until 17+', () => {
  const s = act(deal(rigged([10, 2, 8, 3, 2, 2, 3, 9])), 'stand');
  // 2+3+2+2+3 = 12 → +9 = 21
  assert.equal(handTotal(s.round!.dealer).total, 21);
  assert.equal(s.round!.dealer.length, 6);
});

/* double ------------------------------------------------------------- */

test('double down doubles the bet and takes exactly one card', () => {
  const s = act(deal(rigged([6, 10, 5, 7, 10, 10])), 'double');
  const h = s.round!.hands[0];
  assert.equal(h.cards.length, 3);
  assert.equal(h.bet, 200);
  assert.equal(h.result, 'win'); // 21 vs 17
  assert.equal(s.bankroll, 1200);
  assert.match(s.round!.result!.summary, /^더블 승리 \+200$/);
});

test('cannot double without enough chips; cannot double after hitting', () => {
  let s = deal(rigged([6, 10, 5, 7, 2, 10], 100, 150));
  assert.equal(legalActions(s).double, false);
  s = deal(rigged([2, 10, 3, 7, 2, 10]));
  s = act(s, 'hit');
  assert.equal(legalActions(s).double, false);
});

/* split -------------------------------------------------------------- */

test('split plays two hands with independent results', () => {
  // player 8,8 vs dealer 10/7. hand1: 8+3 → double +10 = 21; hand2: 8+10 = 18 stand. Dealer 17.
  let s = deal(rigged([8, 10, 8, 7, 3, 10, 10]));
  s = act(s, 'split');
  assert.equal(s.round!.hands.length, 2);
  assert.equal(s.bankroll, 800);
  assert.equal(s.round!.hands[0].cards.length, 2);
  assert.equal(s.round!.hands[1].cards.length, 1, 'second hand waits for its card');
  s = act(s, 'double'); // DAS
  assert.equal(s.round!.active, 1);
  assert.equal(s.round!.hands[1].cards.length, 2);
  s = act(s, 'stand');
  const [a, b] = s.round!.hands;
  assert.equal(a.result, 'win');
  assert.equal(a.bet, 200);
  assert.equal(b.result, 'win');
  assert.equal(s.round!.result!.net, 300);
  assert.equal(s.bankroll, 1300);
  assert.match(s.round!.result!.summary, /스플릿 2핸드/);
});

test('split aces get one card each and 21 is not a blackjack', () => {
  let s = deal(rigged([1, 9, 1, 8, 13, 5]));
  // dealer 9 up — no insurance
  s = act(s, 'split');
  const r = s.round!;
  assert.equal(r.phase, 'settled');
  assert.equal(r.hands[0].cards.length, 2);
  assert.equal(r.hands[1].cards.length, 2);
  assert.equal(r.hands[0].result, 'win'); // A+K = 21 but paid 1:1
  assert.equal(r.hands[0].payout, 200);
  assert.equal(r.hands[1].result, 'lose'); // A+5 = 16 vs 17
  assert.equal(s.bankroll, 1000);
});

test('split up to 4 hands, no more', () => {
  let s = deal(rigged([8, 10, 8, 7, 8, 8, 8, 2, 2, 2, 2, 2, 2]), seeded(3));
  s = act(s, 'split'); // 2 hands; hand0 = 8,8
  s = act(s, 'split'); // 3 hands; hand0 = 8,8
  s = act(s, 'split'); // 4 hands
  assert.equal(s.round!.hands.length, 4);
  assert.equal(legalActions(s).split, false);
  assert.equal(s.bankroll, 600);
});

test('10 and K count as a pair for splitting', () => {
  const s = deal(rigged([10, 9, 13, 7]));
  assert.equal(legalActions(s).split, true);
});

/* insurance ---------------------------------------------------------- */

test('insurance pays 2:1 when the dealer has blackjack', () => {
  let s = deal(rigged([10, 1, 9, 13]));
  assert.equal(legalActions(s).insurance, true);
  s = resolveInsurance(s, true);
  const r = s.round!;
  assert.equal(r.phase, 'settled');
  assert.equal(r.insurance, 50);
  assert.equal(r.result!.net, 0); // −100 main, +100 insurance
  assert.equal(s.bankroll, 1000);
  assert.match(r.result!.summary, /보험 적중/);
});

test('insurance is lost when the dealer has no blackjack, play continues', () => {
  let s = deal(rigged([10, 1, 9, 7]));
  s = resolveInsurance(s, true);
  assert.equal(s.round!.phase, 'player');
  assert.equal(s.round!.peeked, true);
  s = act(s, 'stand');
  // 19 vs soft 18 → win 100, insurance −50
  assert.equal(s.round!.result!.net, 50);
  assert.equal(s.bankroll, 1050);
});

/* surrender ---------------------------------------------------------- */

test('late surrender returns half the bet; not after a split or a hit', () => {
  let s = act(deal(rigged([10, 10, 6, 7])), 'surrender');
  assert.equal(s.round!.hands[0].result, 'surrender');
  assert.equal(s.bankroll, 950);
  assert.match(s.round!.result!.summary, /^서렌더 −50$/);

  s = act(deal(rigged([10, 10, 2, 7, 2])), 'hit');
  assert.equal(legalActions(s).surrender, false);

  s = act(deal(rigged([8, 10, 8, 7, 2, 2])), 'split');
  assert.equal(legalActions(s).surrender, false);
});

/* shoe --------------------------------------------------------------- */

test('6-deck shoe with cut card near 75% penetration and reshuffle', () => {
  const shoe = freshShoe(seeded(5));
  assert.equal(shoe.cards.length, 312);
  assert.ok(shoe.cut >= 74 && shoe.cut <= 82, `cut ${shoe.cut}`);
  const counts = new Map<string, number>();
  for (const x of shoe.cards) counts.set(`${x.suit}${x.rank}`, (counts.get(`${x.suit}${x.rank}`) ?? 0) + 1);
  assert.equal(counts.size, 52);
  for (const n of counts.values()) assert.equal(n, 6);

  let s = createGame(seeded(6));
  s.shoe.cards = s.shoe.cards.slice(0, s.shoe.cut); // reached the cut card
  assert.equal(needsShuffle(s.shoe), true);
  s = addChip(s, 25);
  s = deal(s, seeded(7));
  assert.equal(s.round!.reshuffled, true);
  assert.equal(s.shoe.cards.length, 312 - 4 - (s.round!.dealer.length - 2));
});

/* betting ------------------------------------------------------------ */

test('bet limits, rebet and rebuy', () => {
  let s = createGame(seeded(8));
  for (let i = 0; i < 5; i++) s = addChip(s, 500);
  assert.equal(s.pendingBet, MAX_BET);
  s = { ...s, pendingBet: 0, lastBet: 300 };
  s = rebet(s, 2);
  assert.equal(s.pendingBet, 500);
  s = { ...s, bankroll: 40, pendingBet: 0 };
  s = rebet(s, 1);
  assert.equal(s.pendingBet, 40);
  s = { ...s, bankroll: 2.5, pendingBet: 0 };
  assert.equal(isBroke(s), true);
  assert.equal(addChip(s, MIN_BET).pendingBet, 0);
  s = rebuy(s);
  assert.equal(s.bankroll, 1000);
  assert.equal(s.stats.rebuys, 1);
  assert.equal(deal({ ...s, pendingBet: 3 }).round, null, 'bet below minimum is not dealt');
  assert.equal(deal({ ...s, pendingBet: 505 }).round, null, 'bet above maximum is not dealt');
});

/* strategy ----------------------------------------------------------- */

test('basic strategy textbook spots', () => {
  const all = { double: true, split: true, surrender: true };
  const up = (r: number) => c(r);
  assert.equal(basicStrategy([c(10), c(6)], up(10), all).action, 'surrender');
  assert.equal(basicStrategy([c(10), c(6)], up(10), { ...all, surrender: false }).action, 'hit');
  assert.equal(basicStrategy([c(10), c(6)], up(6), all).action, 'stand');
  assert.equal(basicStrategy([c(6), c(5)], up(10), all).action, 'double');
  assert.equal(basicStrategy([c(6), c(5)], up(1), all).action, 'hit');
  assert.equal(basicStrategy([c(8), c(8)], up(1), all).action, 'split');
  assert.equal(basicStrategy([c(10), c(13)], up(6), all).action, 'stand');
  assert.equal(basicStrategy([c(9), c(9)], up(7), all).action, 'stand');
  assert.equal(basicStrategy([c(1), c(7)], up(4), all).action, 'double');
  assert.equal(basicStrategy([c(1), c(7)], up(4), { ...all, double: false }).action, 'stand');
  assert.equal(basicStrategy([c(1), c(7)], up(9), all).action, 'hit');
  assert.equal(basicStrategy([c(5), c(5)], up(9), all).action, 'double');
  assert.equal(basicStrategy([c(10), c(2)], up(3), all).action, 'hit');
  assert.equal(basicStrategy([c(1), c(1)], up(1), all).action, 'split');
  assert.equal(basicStrategy([c(2), c(3), c(4), c(5)], up(5), all).action, 'stand');
});

/* card counting ------------------------------------------------------ */

test('Hi-Lo tags and a fresh shoe counts zero', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((r) => hiLo(c(r))), [-1, 1, 1, 1, 1, 1, 0, 0, 0, -1, -1, -1, -1]);
  const shoe = freshShoe(seeded(21));
  const info = countInfo(shoe);
  assert.equal(info.running, 0);
  assert.equal(info.decksLeft, 6);
  assert.equal(info.trueCount, 0);
});

test('running count follows the dealt cards; hidden cards (hole card) are not counted', () => {
  let s = addChip(createGame(seeded(22)), 25);
  s = deal(s, seeded(22));
  const r = s.round!;
  const all = [...r.dealer, ...r.hands.flatMap((h) => h.cards)].map((d) => d.c);
  const seen = all.reduce((a, x) => a + hiLo(x), 0);
  assert.equal(countInfo(s.shoe).running, seen);
  const hole = r.dealer[1].c;
  const withHole = countInfo(s.shoe, [hole]);
  assert.equal(withHole.running, seen - hiLo(hole));
  assert.ok(Math.abs(withHole.decksLeft - (s.shoe.cards.length + 1) / 52) < 1e-9);
  // true count divides by the decks left
  const shoe = { cards: Array.from({ length: 104 }, () => c(9)), size: 312, cut: 10 };
  const low = { ...shoe, cards: [...shoe.cards.slice(0, 100), c(10), c(10), c(1), c(13)] }; // 4 high cards still in: +4 seen
  assert.equal(countInfo(low).running, 4);
  assert.equal(countInfo(low).trueCount, 2);
});

test('session stats track the biggest single-round win', () => {
  let s = rigged([1, 9, 13, 7], 100); // blackjack vs 16 → +150
  s = deal(s, seeded(1));
  assert.equal(s.stats.biggestWin, 150);
  s = { ...s, pendingBet: 100, shoe: { cards: [...Array.from({ length: 150 }, () => c(9)), ...[10, 10, 10, 9].map(c).reverse()], size: 312, cut: 10 } };
  s = deal(s, seeded(1));
  s = act(s, 'stand', seeded(1)); // 20 vs 19 → +100
  assert.equal(s.round!.result!.net, 100);
  assert.equal(s.stats.biggestWin, 150, 'keeps the largest');
  // older saves without the field get 0
  const old = JSON.parse(JSON.stringify(s));
  delete old.stats.biggestWin;
  assert.equal(parseSaved(old)!.stats.biggestWin, 0);
});

/* persistence -------------------------------------------------------- */

test('saved sessions round-trip and garbage is rejected', () => {
  let s = addChip(createGame(seeded(9)), 25);
  s = deal(s, seeded(9));
  const back = parseSaved(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s);
  assert.equal(parseSaved(null), null);
  assert.equal(parseSaved({ v: 1, bankroll: 'x' }), null);
  assert.equal(parseSaved({ ...JSON.parse(JSON.stringify(s)), bankroll: -5 }), null);
  assert.equal(parseSaved({ ...JSON.parse(JSON.stringify(s)), round: { phase: 'player' } }), null);
});

/* long simulation ---------------------------------------------------- */

test('10,000 simulated rounds conserve chips and never throw', () => {
  const rand = seeded(42);
  let s = createGame(rand);
  let shuffles = 0;
  let splits = 0;
  let doubles = 0;
  let insurances = 0;
  let surrenders = 0;
  let maxHands = 1;
  for (let round = 0; round < 10000; round++) {
    if (isBroke(s)) s = rebuy(s);
    const before = s.bankroll;
    const bet = Math.min(Math.max(MIN_BET, Math.round((rand() * 200) / 5) * 5), Math.floor(s.bankroll / 5) * 5, MAX_BET);
    s = { ...s, round: null, pendingBet: bet };
    s = deal(s, rand);
    const r0 = s.round!;
    assert.ok(r0, 'round dealt');
    if (r0.reshuffled) shuffles++;
    if (r0.phase === 'insurance') {
      const take = rand() < 0.3 && legalActions(s).insurance;
      if (take) insurances++;
      s = resolveInsurance(s, take, rand);
    }
    let guard = 0;
    while (s.round!.phase === 'player') {
      assert.ok(guard++ < 60, 'round terminates');
      const advice = adviseCurrent(s)!;
      const legal = legalActions(s);
      assert.ok(legal[advice.action], `advice ${advice.action} is legal`);
      // mostly follow basic strategy, sometimes act randomly to cover odd paths
      let a = advice.action;
      if (rand() < 0.15) {
        const opts = (['hit', 'stand', 'double', 'split', 'surrender'] as const).filter((x) => legal[x]);
        a = opts[Math.floor(rand() * opts.length)];
      }
      if (a === 'split') splits++;
      if (a === 'double') doubles++;
      if (a === 'surrender') surrenders++;
      s = act(s, a, rand);
      assert.ok(s.bankroll >= 0, 'bankroll never negative');
    }
    const r = s.round!;
    assert.equal(r.phase, 'settled');
    maxHands = Math.max(maxHands, r.hands.length);
    const res = r.result!;
    const wagered = r.hands.reduce((x, h) => x + h.bet, 0) + r.insurance;
    assert.equal(res.wagered, wagered);
    assert.equal(res.net, res.returned - res.wagered);
    assert.equal(s.bankroll, before + res.net, 'chips conserved');
    assert.ok(Number.isInteger(s.bankroll * 2), 'amounts stay on half chips');
    for (const h of r.hands) {
      assert.ok(h.result);
      const t = handTotal(h.cards);
      if (h.result === 'bust') assert.ok(t.total > 21);
      if (h.splitAces) assert.equal(h.cards.length, 2);
      if (h.doubled) assert.equal(h.cards.length, 3);
    }
    if (!r.dealerBlackjack && r.hands.some((h) => h.result !== 'bust' && h.result !== 'surrender' && h.result !== 'blackjack')) {
      assert.ok(handTotal(r.dealer).total >= 17, 'dealer drew to 17');
    }
    // dealer never draws on 17+
    const pre = r.dealer.slice(0, -1);
    if (r.dealer.length > 2) assert.ok(handTotal(pre).total < 17, 'dealer did not hit 17');
    // round-trip a save every so often
    if (round % 500 === 0) assert.deepEqual(parseSaved(JSON.parse(JSON.stringify(s))), s);
  }
  assert.ok(shuffles > 20, `reshuffled ${shuffles} times`);
  assert.ok(splits > 50 && doubles > 200 && insurances > 20 && surrenders > 20);
  assert.equal(maxHands, 4);
  assert.equal(s.stats.rounds, 10000);
});
