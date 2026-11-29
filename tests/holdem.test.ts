import test from 'node:test';
import assert from 'node:assert/strict';

import { mulberry32, parseCards, cardStr, type Card } from '../src/cardgames/holdem/cards.ts';
import { score, handName, bestFive, categoryOf, Cat } from '../src/cardgames/holdem/evaluator.ts';
import {
  applyAction,
  legalActions,
  startHand,
  newMatch,
  nextHand,
  chipsInPlay,
  validateMatch,
  restoreMatch,
  toSaved,
  updateProfile,
  emptyProfile,
  concludeHand,
  potSize,
  TOTAL_CHIPS,
  blindsFor,
  type HandState,
  type MatchState,
  type PlayerAction,
  type Seat,
} from '../src/cardgames/holdem/engine.ts';
import { decideAI, drawText } from '../src/cardgames/holdem/ai.ts';
import { preflopEquity, preflopPercentile } from '../src/cardgames/holdem/preflop.ts';

const S = (s: string) => score(parseCards(s));
const name = (s: string) => handName(S(s));

/* ------------------------------------------------------------------ */
/* Evaluator                                                           */
/* ------------------------------------------------------------------ */

test('evaluator names every category (best of 7)', () => {
  assert.equal(name('As Ks Qs Js Ts 2d 3c'), '로열 플러시');
  assert.equal(name('9h 8h 7h 6h 5h Ad Ac'), '스트레이트 플러시');
  assert.equal(name('7c 7d 7h 7s Kd 2c 3c'), '포카드');
  assert.equal(name('Qc Qd Qh 4s 4d 2c 9c'), '풀하우스');
  assert.equal(name('Ah 9h 7h 4h 2h Kd Kc'), '플러시');
  assert.equal(name('9c 8d 7h 6s 5d Kd Kc'), '스트레이트');
  assert.equal(name('8c 8d 8h Ks 2d 4c 6s'), '트리플');
  assert.equal(name('Jc Jd 5h 5s Ad 2c 3s'), '투페어');
  assert.equal(name('Tc Td 5h 7s Ad 2c 3s'), '원페어');
  assert.equal(name('Ac Jd 9h 7s 5d 3c 2h'), '하이카드');
});

test('evaluator: wheel straight and wheel straight flush rank lowest', () => {
  assert.equal(name('Ad 2c 3h 4s 5d Kc Qh'), '스트레이트');
  assert.ok(S('Ad 2c 3h 4s 5d Kc Qh') < S('2d 3c 4h 5s 6d Kc Qh'), 'wheel < 6-high straight');
  assert.equal(name('Ah 2h 3h 4h 5h Kc Qd'), '스트레이트 플러시');
  assert.ok(S('Ah 2h 3h 4h 5h Kc Qd') < S('2h 3h 4h 5h 6h Kc Qd'));
  // A-K-Q-J-T beats K-high; no wrap-around straight
  assert.equal(name('Qd Kc Ah 2s 3d 8c 9h'), '하이카드');
  const { five } = bestFive(parseCards('Ad 2c 3h 4s 5d Kc Qh'));
  assert.deepEqual(five.map(cardStr), ['5d', '4s', '3h', '2c', 'Ad']);
});

test('evaluator: kickers and tie-breaks', () => {
  // pair kickers
  assert.ok(S('Ac Ad Kh 7s 5d 3c 2h') > S('Ac Ad Qh 7s 5d 3c 2h'));
  // two pair: higher second pair, then kicker
  assert.ok(S('Kc Kd 9h 9s 2d 3c 4h') > S('Kc Kd 8h 8s Ad 3c 4h'));
  assert.ok(S('Kc Kd 9h 9s Ad 3c 4h') > S('Kc Kd 9h 9s Qd 3c 4h'));
  // three pairs: only the best two count, kicker can be the third pair
  assert.equal(S('Kc Kd 9h 9s 4d 4c 2h'), S('Kc Kd 9h 9s 4d 3c 2h'));
  assert.ok(S('Kc Kd 9h 9s 5d 5c 2h') > S('Kc Kd 9h 9s 4d 3c 2h'));
  // trips kickers
  assert.ok(S('8c 8d 8h As 2d 4c 6s') > S('8c 8d 8h Ks Qd 4c 6s'));
  // full house: trips rank first; two trips -> best full house
  assert.ok(S('3c 3d 3h As Ad 4c 6s') < S('4c 4d 4h 2s 2d 9c 6s'));
  assert.equal(S('Qc Qd Qh 9s 9d 9c 2s'), S('Qc Qd Qh 9s 9d 5c 2s'));
  // quads kicker
  assert.ok(S('7c 7d 7h 7s Kd 2c 3c') > S('7c 7d 7h 7s Qd Jc Tc'));
  // flush: all five cards compared
  assert.ok(S('Ah 9h 7h 4h 3h Kd Kc') > S('Ah 9h 7h 4h 2h Kd Kc'));
  // six flush cards: best five used
  assert.equal(S('Ah 9h 7h 4h 3h 2h Kc'), S('Ah 9h 7h 4h 3h Kd Kc'));
  // straight: higher top card
  assert.ok(S('Tc 9d 8h 7s 6d 2c 2h') > S('9c 8d 7h 6s 5d 2c 2h'));
  // high card: fifth kicker decides, sixth/seventh don't
  assert.ok(S('Ac Jd 9h 7s 5d 3c 2h') > S('Ac Jd 9h 7s 4d 3c 2h'));
  assert.equal(S('Ac Jd 9h 7s 5d 3c 2h'), S('Ac Jd 9h 7s 5d 4c 2h'));
  // board plays: identical score = split
  assert.equal(S('2c 3d As Ks Qs Js Ts'), S('4h 5h As Ks Qs Js Ts'));
});

test('bestFive picks the winning five', () => {
  const r = bestFive(parseCards('Qc Qd Qh 4s 4d 2c 9c'));
  assert.equal(categoryOf(r.score), Cat.FullHouse);
  assert.deepEqual(r.five.map(cardStr).sort(), ['4d', '4s', 'Qc', 'Qd', 'Qh'].sort());
  const f = bestFive(parseCards('Ah 9h 7h 4h 3h 2h Kc'));
  assert.deepEqual(f.five.map(cardStr), ['Ah', '9h', '7h', '4h', '3h']);
});

test('preflop chart is sane', () => {
  const [aa, kk, sevenTwo, aks] = [parseCards('As Ad'), parseCards('Ks Kd'), parseCards('7s 2d'), parseCards('As Ks')];
  assert.ok(preflopEquity(aa[0], aa[1]) > 0.84);
  assert.ok(preflopEquity(kk[0], kk[1]) < preflopEquity(aa[0], aa[1]));
  assert.ok(preflopEquity(sevenTwo[0], sevenTwo[1]) < 0.36);
  assert.ok(preflopPercentile(aa[0], aa[1]) < 0.01);
  assert.ok(preflopPercentile(aks[0], aks[1]) < 0.06);
  assert.ok(preflopPercentile(sevenTwo[0], sevenTwo[1]) > 0.9);
  assert.equal(drawText(parseCards('Ah 9h'), parseCards('2h 7h Kc')), '플러시 드로우');
  assert.equal(drawText(parseCards('8c 9d'), parseCards('Ts Jh 2c')), '양방 스트레이트 드로우');
});

/* ------------------------------------------------------------------ */
/* Betting rules                                                       */
/* ------------------------------------------------------------------ */

/** Build a hand with fixed hole cards and board order. */
function rigged(stacks: [number, number], button: Seat, hole0: string, hole1: string, board: string, no = 1): HandState {
  const h = startHand(stacks, no, button, mulberry32(1));
  const h0 = parseCards(hole0);
  const h1 = parseCards(hole1);
  const b = parseCards(board);
  const used = new Set<Card>([...h0, ...h1, ...b]);
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  // deck order: burn, flop×3, burn, turn, burn, river, then the rest
  const deck = [rest[0], b[0], b[1], b[2], rest[1], b[3], rest[2], b[4], ...rest.slice(3)];
  return { ...h, deck, seats: [{ ...h.seats[0], hole: h0 }, { ...h.seats[1], hole: h1 }] };
}

const act = (h: HandState, ...as: PlayerAction[]) => as.reduce((s, a) => applyAction(s, a), h);

test('heads-up blinds and acting order', () => {
  const h = startHand([1000, 1000], 1, 0, mulberry32(3));
  assert.equal(h.seats[0].street, 10, 'button posts the small blind');
  assert.equal(h.seats[1].street, 20, 'other seat posts the big blind');
  assert.equal(h.toAct, 0, 'button acts first preflop');
  const l = legalActions(h)!;
  assert.equal(l.callAmount, 10);
  assert.equal(l.minTo, 40, 'min raise to = 20 + 20');
  // SB limps, BB has the option
  let s = applyAction(h, { type: 'call' });
  assert.equal(s.street, 'preflop');
  assert.equal(s.toAct, 1, 'big blind gets the option');
  assert.ok(legalActions(s)!.canCheck);
  s = applyAction(s, { type: 'check' });
  assert.equal(s.street, 'flop');
  assert.equal(s.board.length, 3);
  assert.equal(s.toAct, 1, 'big blind (out of position) acts first postflop');
  s = act(s, { type: 'check' }, { type: 'check' });
  assert.equal(s.street, 'turn');
  assert.equal(s.toAct, 1);
  // blinds rise every 10 hands
  assert.deepEqual(blindsFor(10), [10, 20]);
  assert.deepEqual(blindsFor(11), [15, 30]);
  assert.deepEqual(blindsFor(21), [25, 50]);
});

test('min-raise rules', () => {
  let h = startHand([1000, 1000], 1, 0, mulberry32(4));
  assert.throws(() => applyAction(h, { type: 'raise', to: 39 }), /illegal/);
  h = applyAction(h, { type: 'raise', to: 60 }); // raise of 40
  const l = legalActions(h)!;
  assert.equal(l.callAmount, 40);
  assert.equal(l.minTo, 100, 're-raise must be at least the last raise size (40)');
  h = applyAction(h, { type: 'raise', to: 160 }); // raise of 100
  assert.equal(legalActions(h)!.minTo, 260);
  h = applyAction(h, { type: 'call' });
  assert.equal(h.street, 'flop');
  assert.equal(potSize(h), 320);
  const lf = legalActions(h)!;
  assert.ok(lf.isBet);
  assert.equal(lf.minTo, 20, 'minimum bet postflop = big blind');
  h = applyAction(h, { type: 'raise', to: 50 });
  assert.equal(legalActions(h)!.minTo, 100, 'raise over a 50 bet is to at least 100');
});

test('all-in for less does not reopen the minimum and the uncalled bet is returned', () => {
  // Seat 1 (BB) has only 70 behind after posting 20 → total 90.
  let h = rigged([1000, 90], 0, 'As Ad', 'Kc Kd', '2c 7d 9h Js 3s');
  h = applyAction(h, { type: 'raise', to: 60 }); // raise of 40
  let l = legalActions(h)!;
  assert.equal(l.maxTo, 90);
  assert.equal(l.minTo, 90, 'only an all-in for less is available (min would be 100)');
  h = applyAction(h, { type: 'raise', to: 90 }); // all-in raise of 30 (< 40)
  assert.equal(h.minRaise, 40, 'short all-in does not change the min raise');
  l = legalActions(h)!;
  assert.equal(l.canRaise, false, 'nobody left to raise against');
  assert.equal(l.callAmount, 30);
  h = applyAction(h, { type: 'call' });
  assert.ok(h.result, 'board runs out automatically');
  assert.equal(h.board.length, 5);
  assert.equal(h.result!.pot, 180);
  assert.deepEqual(h.result!.winners, [0]);
  assert.equal(h.seats[0].stack, 1090);
  assert.equal(h.seats[1].stack, 0);

  // Big stack shoves 1000 into a 300 stack: 700 comes back uncalled.
  let g = rigged([1000, 300], 0, '7c 2d', 'Ah Ac', 'Ks Qd 9c 4h 3d');
  g = applyAction(g, { type: 'raise', to: 1000 });
  g = applyAction(g, { type: 'call' });
  assert.ok(g.result);
  assert.deepEqual(g.result!.refund, { seat: 0, amount: 700 });
  assert.equal(g.result!.pot, 600);
  assert.equal(g.seats[1].stack, 600);
  assert.equal(g.seats[0].stack, 700);
});

test('fold returns the uncalled bet and awards the pot', () => {
  let h = startHand([1000, 1000], 1, 1, mulberry32(9));
  // seat 1 is the button / small blind
  h = act(h, { type: 'raise', to: 60 }, { type: 'raise', to: 200 }, { type: 'fold' });
  assert.ok(h.result);
  assert.equal(h.result!.reason, 'fold');
  assert.deepEqual(h.result!.winners, [0]);
  assert.deepEqual(h.result!.refund, { seat: 0, amount: 140 });
  assert.equal(h.result!.pot, 120);
  assert.equal(h.seats[0].stack, 1060);
  assert.equal(h.seats[1].stack, 940);
  assert.deepEqual(h.result!.net, [60, -60]);
});

test('short blinds: a stack smaller than the blind is all-in at once', () => {
  // BB has 15 (< 20). SB matches 15, the extra 5... SB posted 10, needs to call 5.
  let h = startHand([1000, 15], 1, 0, mulberry32(5));
  assert.equal(h.seats[1].street, 15);
  assert.equal(h.seats[1].stack, 0);
  assert.equal(h.toAct, 0);
  const l = legalActions(h)!;
  assert.equal(l.callAmount, 5);
  assert.equal(l.canRaise, false);
  h = applyAction(h, { type: 'call' });
  assert.ok(h.result);
  assert.equal(h.result!.pot, 30);
  // SB short: posts 5 all-in, BB's extra 15 is returned
  const g = startHand([5, 1000], 1, 0, mulberry32(6));
  assert.ok(g.result, 'nothing to decide');
  assert.equal(g.result!.pot, 10);
  assert.deepEqual(g.result!.refund, { seat: 1, amount: 15 });
  assert.equal(g.seats[0].stack + g.seats[1].stack, 1005);
});

test('split pot when the board plays', () => {
  let h = rigged([1000, 1000], 0, '2c 3d', '4h 2s', 'As Ks Qs Js Ts');
  h = act(h, { type: 'call' }, { type: 'check' });
  for (let i = 0; i < 6; i++) h = applyAction(h, { type: 'check' });
  assert.ok(h.result);
  assert.deepEqual(h.result!.winners, [0, 1]);
  assert.deepEqual(h.result!.payout, [20, 20]);
  assert.equal(h.seats[0].stack, 1000);
  assert.equal(h.result!.hands![0].name, '로열 플러시');
  // kicker decides
  let k = rigged([1000, 1000], 0, 'Ac 2d', 'Kh 3s', 'Ad Kd 7c 8s 9h');
  k = act(k, { type: 'raise', to: 100 }, { type: 'call' });
  for (let i = 0; i < 6; i++) k = applyAction(k, { type: 'check' });
  assert.deepEqual(k.result!.winners, [0]);
  assert.equal(k.result!.hands![0].name, '원페어');
});

/* ------------------------------------------------------------------ */
/* Simulation: chip conservation & AI strength                         */
/* ------------------------------------------------------------------ */

function randomAction(h: HandState, rand: () => number): PlayerAction {
  const l = legalActions(h)!;
  const r = rand();
  if (l.canRaise && r < 0.25) {
    const to = l.minTo + Math.floor(rand() * (l.maxTo - l.minTo + 1));
    return { type: 'raise', to: rand() < 0.15 ? l.maxTo : to };
  }
  if (l.canFold && r < 0.4) return { type: 'fold' };
  return l.canCheck ? { type: 'check' } : { type: 'call' };
}

test('chip conservation over thousands of random hands', () => {
  const rand = mulberry32(2024);
  let hands = 0;
  let showdowns = 0;
  let splits = 0;
  let matches = 0;
  while (hands < 6000) {
    let m: MatchState = newMatch(rand);
    matches++;
    for (;;) {
      let h = m.hand;
      while (!h.result) {
        assert.equal(chipsInPlay(h), TOTAL_CHIPS);
        const a = randomAction(h, rand);
        assert.ok(legalActions(h));
        h = applyAction(h, a);
      }
      hands++;
      assert.equal(h.seats[0].stack + h.seats[1].stack, TOTAL_CHIPS, `hand ${h.no}`);
      assert.equal(h.result.payout[0] + h.result.payout[1], h.result.pot);
      assert.equal(h.result.net[0] + h.result.net[1], 0);
      if (h.result.reason === 'showdown') showdowns++;
      if (h.result.winners.length === 2) splits++;
      m = { ...m, hand: h };
      // round-trip through JSON like the session store
      if (hands % 7 === 0) assert.ok(validateMatch(JSON.parse(JSON.stringify(m))));
      m = nextHand(m, rand);
      if (m.winner !== null) break;
    }
  }
  assert.ok(showdowns > 500 && splits > 0, `showdowns ${showdowns}, splits ${splits}, matches ${matches}`);
});

test('session validation rejects tampered data', () => {
  const m = newMatch(mulberry32(77));
  assert.ok(validateMatch(JSON.parse(JSON.stringify(m))));
  assert.equal(validateMatch(null), null);
  assert.equal(validateMatch({ v: 2 }), null);
  const bad = JSON.parse(JSON.stringify(m));
  bad.hand.seats[0].stack += 100;
  assert.equal(validateMatch(bad), null, 'chips not conserved');
  const dup = JSON.parse(JSON.stringify(m));
  dup.hand.seats[0].hole[0] = dup.hand.seats[1].hole[0];
  assert.equal(validateMatch(dup), null, 'duplicate card');
});


/* ------------------------------------------------------------------ */
/* Saved sessions: the undealt deck is never stored                    */
/* ------------------------------------------------------------------ */

/** Play a few actions so the hand is mid-street (flop dealt). */
function midHandMatch(seed: number): MatchState {
  const rand = mulberry32(seed);
  const m = newMatch(rand);
  let h = m.hand;
  // limp / check to the flop
  h = applyAction(h, { type: 'call' });
  h = applyAction(h, { type: 'check' });
  assert.equal(h.street, 'flop');
  return { ...m, hand: h };
}

test('saved session contains no deck and no unseen cards', () => {
  const m = midHandMatch(5);
  const saved = toSaved(m);
  const json = JSON.stringify(saved);
  assert.ok(!('deck' in saved.hand), 'deck stripped');
  assert.ok(!json.includes('"deck"'));
  // Every card number in the save is a dealt card (holes + board, incl. showdown/recap copies).
  const dealt = new Set<number>([...m.hand.board, ...m.hand.seats[0].hole, ...m.hand.seats[1].hole]);
  const cardsInSave = [...saved.hand.board, ...saved.hand.seats[0].hole, ...saved.hand.seats[1].hole];
  assert.ok(cardsInSave.every((c) => dealt.has(c)));
  // The in-memory match still has its deck (saving does not mutate it).
  assert.equal(m.hand.deck.length, 52 - 4 - 3 - 1);
});

test('resume reshuffles the unseen cards and keeps everything already dealt', () => {
  const m = midHandMatch(9);
  const saved = JSON.parse(JSON.stringify(toSaved(m)));
  const a = restoreMatch(saved, mulberry32(1))!;
  const b = restoreMatch(saved, mulberry32(2))!;
  assert.ok(a && b, 'restores');
  for (const r of [a, b]) {
    assert.deepEqual(r.hand.board, m.hand.board);
    assert.deepEqual(r.hand.seats[0].hole, m.hand.seats[0].hole);
    assert.deepEqual(r.hand.seats[1].hole, m.hand.seats[1].hole);
    assert.equal(r.hand.deck.length, m.hand.deck.length, 'same remaining length (burns removed)');
    const all = new Set([...r.hand.deck, ...r.hand.board, ...r.hand.seats[0].hole, ...r.hand.seats[1].hole]);
    assert.equal(all.size, r.hand.deck.length + 7, 'no duplicates with dealt cards');
    assert.equal(chipsInPlay(r.hand), TOTAL_CHIPS);
  }
  assert.notDeepEqual(a.hand.deck, b.hand.deck, 'different shuffles');
  assert.notDeepEqual(a.hand.deck, m.hand.deck, 'not the original order');
  // The resumed hand plays on normally.
  let h = a.hand;
  while (!h.result) h = applyAction(h, legalActions(h)!.canCheck ? { type: 'check' } : { type: 'call' });
  assert.equal(h.board.length, 5);
  assert.equal(h.seats[0].stack + h.seats[1].stack, TOTAL_CHIPS);
});

test('resumed turn card is uniformly distributed over the unseen cards', () => {
  const m = midHandMatch(21);
  const saved = JSON.parse(JSON.stringify(toSaved(m)));
  const counts = new Map<number, number>();
  const N = 9000;
  const rand = mulberry32(3);
  for (let i = 0; i < N; i++) {
    const r = restoreMatch(saved, rand)!;
    // the next street burns deck[0] and deals deck[1]
    const turn = r.hand.deck[1];
    counts.set(turn, (counts.get(turn) ?? 0) + 1);
  }
  const unseen = 52 - 7; // 45 cards the player has not seen (burn cards included)
  assert.equal(counts.size, unseen);
  const exp = N / unseen;
  let chi = 0;
  for (const c of counts.values()) chi += (c - exp) ** 2 / exp;
  assert.ok(chi < 90, `chi² ${chi.toFixed(1)} (44 dof)`);
});

test('legacy v1 saves are migrated (their deck is discarded) and garbage is rejected', () => {
  const m = midHandMatch(33);
  const legacy = JSON.parse(JSON.stringify({ ...m, v: 1 }));
  delete legacy.profile[0].pfr; // older profiles had fewer counters
  const r = restoreMatch(legacy, mulberry32(4))!;
  assert.ok(r, 'migrated');
  assert.equal(r.v, 2);
  assert.equal(r.profile[0].pfr, 0);
  assert.notDeepEqual(r.hand.deck, m.hand.deck);
  assert.equal(restoreMatch(null), null);
  assert.equal(restoreMatch({ v: 3 }), null);
  assert.equal(restoreMatch('x'), null);
  const bad = JSON.parse(JSON.stringify(toSaved(m)));
  bad.hand.seats[1].hole[0] = bad.hand.board[0];
  assert.equal(restoreMatch(bad), null, 'duplicate card');
  const rich = JSON.parse(JSON.stringify(toSaved(m)));
  rich.hand.seats[0].stack += 50;
  assert.equal(restoreMatch(rich), null, 'chips not conserved');
  const finished = JSON.parse(JSON.stringify(toSaved({ ...m, winner: 0 })));
  assert.equal(restoreMatch(finished), null, 'finished matches are not resumed');
});

test('hand recap keeps only cards that were shown', () => {
  const rand = mulberry32(8);
  let m = newMatch(rand);
  let h = applyAction(m.hand, { type: 'raise', to: 60 });
  h = applyAction(h, { type: 'fold' });
  m = concludeHand({ ...m, hand: h });
  const rc = m.history[0].recap!;
  assert.equal(rc.ai, null, 'AI cards hidden after a fold');
  assert.equal(rc.board.length, 0);
  assert.equal(rc.folder, h.button === 0 ? 1 : 0);
});

test('profile tracks preflop and postflop tendencies', () => {
  // Button raises, big blind calls; flop: BB checks, button bets, BB folds.
  let h = startHand([1000, 1000], 1, 0, mulberry32(12));
  h = applyAction(h, { type: 'raise', to: 60 });
  h = applyAction(h, { type: 'call' });
  h = applyAction(h, { type: 'check' });
  h = applyAction(h, { type: 'raise', to: 80 });
  h = applyAction(h, { type: 'fold' });
  const sb = updateProfile(emptyProfile(), h, 0);
  const bb = updateProfile(emptyProfile(), h, 1);
  assert.equal(sb.sbHands, 1);
  assert.equal(sb.sbRaise, 1);
  assert.equal(sb.pfr, 1);
  assert.equal(sb.postAggr, 1);
  assert.equal(bb.preFaced, 1);
  assert.equal(bb.preFolds, 0);
  assert.equal(bb.vpip, 1);
  assert.equal(bb.postChecks, 1);
  assert.equal(bb.postFaced, 1);
  assert.equal(bb.postFolds, 1);
  assert.equal(bb.postSize, Math.round((80 / 200) * 1000));
});

function playMatch(levels: [number, number], seed: number): { winner: Seat; hands: number } {
  const rand = mulberry32(seed);
  let m = newMatch(rand);
  for (;;) {
    let h = m.hand;
    while (!h.result) {
      const seat = h.toAct!;
      const a = decideAI(h, levels[seat], { rand, timeMs: 1000, profile: m.profile[seat === 0 ? 1 : 0] });
      h = applyAction(h, a);
    }
    m = nextHand({ ...m, hand: h }, rand);
    if (m.winner !== null) return { winner: m.winner, hands: m.hand.no };
  }
}

test('AI decisions are legal and fast at every level', () => {
  const rand = mulberry32(11);
  for (let lv = 0; lv < 5; lv++) {
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      let h = startHand([1000, 1000], 1, (i % 2) as Seat, rand);
      while (!h.result) {
        const t0 = performance.now();
        const a = decideAI(h, lv, { rand });
        worst = Math.max(worst, performance.now() - t0);
        h = applyAction(h, a); // throws if illegal
      }
    }
    assert.ok(worst < 250, `Lv.${lv + 1} worst decision ${worst.toFixed(1)} ms`);
  }
});

const MATCHES = Number(process.env.HOLDEM_MATCHES ?? 40);

for (const lv of [2, 3, 4]) {
  test(`Lv.${lv + 1} beats Lv.1 more often than not (${MATCHES} matches)`, () => {
    let wins = 0;
    let hands = 0;
    for (let i = 0; i < MATCHES; i++) {
      const strongSeat: Seat = (i % 2) as Seat;
      const levels: [number, number] = strongSeat === 0 ? [lv, 0] : [0, lv];
      const r = playMatch(levels, 1000 + i);
      if (r.winner === strongSeat) wins++;
      hands += r.hands;
    }
    console.log(`  Lv.${lv + 1} vs Lv.1: ${wins}/${MATCHES} wins, avg ${(hands / MATCHES).toFixed(0)} hands`);
    assert.ok(wins > MATCHES / 2, `Lv.${lv + 1} won only ${wins}/${MATCHES}`);
  });
}

test('Lv.5 beats a calling station and calls a reckless shover correctly', () => {
  const station = (h: HandState): PlayerAction => (legalActions(h)!.canCheck ? { type: 'check' } : { type: 'call' });
  let wins = 0;
  const N = 12;
  for (let i = 0; i < N; i++) {
    const rand = mulberry32(500 + i);
    let m = newMatch(rand);
    const aiSeat: Seat = (i % 2) as Seat;
    while (m.winner === null) {
      let h = m.hand;
      while (!h.result) {
        const s = h.toAct!;
        h = applyAction(h, s === aiSeat ? decideAI(h, 4, { rand, profile: m.profile[s === 0 ? 1 : 0] }) : station(h));
      }
      m = nextHand({ ...m, hand: h }, rand);
    }
    if (m.winner === aiSeat) wins++;
  }
  console.log(`  Lv.5 vs calling station: ${wins}/${N}`);
  assert.ok(wins >= 9, `Lv.5 beat the station only ${wins}/${N}`);

  // An opponent who has shoved every hand so far: call wide with real hands, still fold trash.
  const jammerProfile = { ...emptyProfile(), hands: 30, vpip: 30, pfr: 30, preAllIn: 30, sbHands: 15, sbRaise: 15, aggr: 30 };
  const facingJam = (hole: string) => {
    let h = startHand([1000, 1000], 1, 0, mulberry32(1));
    h.seats[1].hole = parseCards(hole);
    h = applyAction(h, { type: 'raise', to: 1000 }); // button (seat 0) shoves
    return decideAI(h, 4, { rand: mulberry32(2), profile: jammerProfile }).type;
  };
  assert.equal(facingJam('As Ah'), 'call');
  assert.equal(facingJam('Kd 9h'), 'call', 'K9o is well ahead of a random shoving range');
  assert.equal(facingJam('7c 2d'), 'fold');
});
