import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CARDS,
  type GsState,
  canSetGukjinPi,
  chooseFlip,
  collect,
  createGame,
  declareGo,
  declareStop,
  flipCard,
  handActions,
  isValidState,
  migrateState,
  mulberry32,
  nextStake,
  piCount,
  playHand,
  setGukjinPi,
  winAllowed,
  scoreCaptures,
  settle,
  toSave,
} from '../src/cardgames/gostop/engine.ts';
import { SEARCH, aiChooseAction, aiGoStop, aiHint, playOut } from '../src/cardgames/gostop/ai.ts';
import * as R from '../src/cardgames/gostop/rollout.ts';

// Keep the searching levels quick and load-independent in tests (the timing test restores the clock).
SEARCH.fixed = true;
SEARCH.play.maxDets = 12;
SEARCH.goFull.maxDets = 60;
SEARCH.flip.maxDets = 8;

const id = (month: number, slot: number) => (month - 1) * 4 + slot;
const pis = (n: number) => {
  // n single 피 from months 1–10 (slots 2 and 3)
  const out: number[] = [];
  for (let m = 1; m <= 10 && out.length < n; m++) for (const s of [2, 3]) if (out.length < n) out.push(id(m, s));
  return out;
};

/** Build a mid-game state by hand: hands, floor, pile, captures. */
function makeState(p: { hands: [number[], number[]]; floor: number[]; pile: number[]; caps?: [number[], number[]] }): GsState {
  const base = createGame(mulberry32(1));
  return {
    ...base,
    hands: p.hands,
    floor: p.floor,
    pile: p.pile,
    caps: p.caps ?? [[], []],
    phase: 'play',
    turn: 0,
    result: null,
    events: [],
    log: [],
  };
}

const allEvents = (s: GsState) => s.events.map((e) => e.type);

test('deck: 48 cards, correct category counts', () => {
  assert.equal(CARDS.length, 48);
  const count = (k: string) => CARDS.filter((c) => c.kind === k).length;
  assert.equal(count('gwang'), 5);
  assert.equal(count('yeol'), 9);
  assert.equal(count('tti'), 10);
  assert.equal(count('pi'), 24);
  assert.equal(CARDS.filter((c) => c.piValue === 2).map((c) => c.label).join(','), '11월 쌍피,12월 쌍피');
  assert.deepEqual(CARDS.filter((c) => c.kind === 'gwang').map((c) => c.month), [1, 3, 8, 11, 12]);
  assert.deepEqual(CARDS.filter((c) => c.godori).map((c) => c.month), [2, 4, 8]);
  assert.deepEqual(CARDS.filter((c) => c.tti === 'hong').map((c) => c.month), [1, 2, 3]);
  assert.deepEqual(CARDS.filter((c) => c.tti === 'cheong').map((c) => c.month), [6, 9, 10]);
  assert.deepEqual(CARDS.filter((c) => c.tti === 'cho').map((c) => c.month), [4, 5, 7]);
  for (let m = 1; m <= 12; m++) assert.equal(CARDS.filter((c) => c.month === m).length, 4);
  assert.ok(CARDS[id(12, 0)].bi);
  assert.ok(CARDS[id(9, 0)].gukjin);
});

test('deal: 10 / 10 / 8 / 20 and the state validates', () => {
  for (let seed = 1; seed < 30; seed++) {
    const s = createGame(mulberry32(seed));
    if (s.phase === 'over') continue; // 총통
    assert.equal(s.hands[0].length, 10);
    assert.equal(s.hands[1].length, 10);
    assert.equal(s.floor.length, 8);
    assert.equal(s.pile.length, 20);
    assert.ok(isValidState(JSON.parse(JSON.stringify(s))));
  }
  assert.equal(isValidState({ v: 1 }), false);
  assert.equal(isValidState(null), false);
});

test('scoring: 광', () => {
  assert.equal(scoreCaptures([id(1, 0), id(3, 0), id(8, 0)]).gwang, 3);
  assert.equal(scoreCaptures([id(1, 0), id(3, 0), id(12, 0)]).gwang, 2); // 비광 포함 3광
  assert.equal(scoreCaptures([id(1, 0), id(3, 0), id(8, 0), id(12, 0)]).gwang, 4);
  assert.equal(scoreCaptures([id(1, 0), id(3, 0), id(8, 0), id(11, 0), id(12, 0)]).gwang, 15);
  assert.equal(scoreCaptures([id(1, 0), id(3, 0)]).gwang, 0);
});

test('scoring: 고도리, 단, 열끗/띠 counts', () => {
  const godori = scoreCaptures([id(2, 0), id(4, 0), id(8, 1)]);
  assert.equal(godori.godori, 5);
  assert.equal(godori.base, 5);
  assert.equal(scoreCaptures([id(1, 1), id(2, 1), id(3, 1)]).hong, 3);
  assert.equal(scoreCaptures([id(6, 1), id(9, 1), id(10, 1)]).cheong, 3);
  assert.equal(scoreCaptures([id(4, 1), id(5, 1), id(7, 1)]).cho, 3);
  // 5 띠 = 1점 (+ 홍단 3)
  const t5 = scoreCaptures([id(1, 1), id(2, 1), id(3, 1), id(4, 1), id(12, 2)]);
  assert.equal(t5.tti, 1);
  assert.equal(t5.base, 4);
  // 6 열끗 = 2점
  assert.equal(scoreCaptures([id(5, 0), id(6, 0), id(7, 0), id(10, 0), id(12, 1), id(2, 0)]).yeol, 2);
});

test('scoring: 피 with 쌍피 and 국진', () => {
  assert.equal(scoreCaptures(pis(9)).pi, 0);
  assert.equal(scoreCaptures(pis(10)).pi, 1);
  assert.equal(scoreCaptures([...pis(8), id(11, 1)]).pi, 1); // 8 + 쌍피 2 = 10
  assert.equal(scoreCaptures([...pis(9), id(11, 1), id(12, 3)]).pi, 4); // 13
  // 국진 counted as 쌍피 when that scores more
  const g = scoreCaptures([...pis(8), id(9, 0)]);
  assert.equal(g.pi, 1);
  assert.ok(g.gukjinAsPi);
  // …and as 열끗 when that is better (5 열끗)
  const y = scoreCaptures([id(5, 0), id(6, 0), id(7, 0), id(10, 0), id(9, 0)]);
  assert.equal(y.yeol, 1);
  assert.equal(y.gukjinAsPi, false);
});

test('settlement: 고, 피박, 광박, 고박, 흔들기', () => {
  const winnerCaps = [id(1, 0), id(3, 0), id(8, 0), ...pis(10)]; // 3광 3 + 피 1 = 4
  const s = makeState({ hands: [[], []], floor: [], pile: [], caps: [winnerCaps, [id(11, 2), id(11, 3)]] });
  let r = settle(s, 0);
  assert.equal(r.base, 4);
  assert.ok(r.piBak); // loser has 2 피
  assert.ok(r.gwangBak); // loser has no 광
  assert.equal(r.total, 4 * 2 * 2);

  s.goCount = [1, 0];
  r = settle(s, 0);
  assert.equal(r.total, (4 + 1) * 4);

  s.goCount = [3, 0];
  r = settle(s, 0);
  assert.equal(r.goMult, 2);
  assert.equal(r.total, (4 + 3) * 2 * 4);

  s.goCount = [0, 2]; // the loser had called 고 → 고박
  s.shakes = [1, 0];
  r = settle(s, 0);
  assert.ok(r.goBak);
  assert.equal(r.shakeMult, 2);
  assert.equal(r.total, 4 * 2 * 2 * 2 * 2);

  // 피박 applies while the loser holds fewer than 7 피 (0 included); 7 or more is exempt
  s.goCount = [0, 0];
  s.shakes = [0, 0];
  s.caps[1] = [...pis(16).slice(10), id(12, 0)]; // 6 피 + 1 광
  r = settle(s, 0);
  assert.equal(r.piBak, true);
  assert.equal(r.gwangBak, false);
  s.caps[1] = [...pis(17).slice(10)]; // 7 피
  assert.equal(settle(s, 0).piBak, false);
  s.caps[1] = [];
  assert.equal(settle(s, 0).piBak, true);

  // 멍박: winner with 7 열끗
  s.caps[0] = [id(2, 0), id(4, 0), id(5, 0), id(6, 0), id(7, 0), id(10, 0), id(12, 1)];
  s.caps[1] = [id(1, 2)];
  r = settle(s, 0);
  assert.ok(r.meongBak);
  assert.equal(r.base, 3);
  assert.equal(r.total, 6);
});

/** Run one turn: play `action`, flip, (choose), collect. */
function turn(s: GsState, action: Parameters<typeof playHand>[1], flipTarget?: number) {
  let t = playHand(s, action);
  t = flipCard(t);
  if (t.phase === 'chooseFlip') t = chooseFlip(t, flipTarget ?? t.pending!.flipChoices[0]);
  return collect(t);
}

test('뻑: played card pairs, flip is the third of the month → all stay on the floor', () => {
  const s = makeState({
    hands: [[id(1, 0)], [id(5, 2)]],
    floor: [id(1, 2), id(6, 2)],
    pile: [id(1, 3), id(7, 2)],
  });
  const t = turn(s, { type: 'play', card: id(1, 0) });
  assert.ok(allEvents(t).includes('ppeok'));
  assert.deepEqual(t.floor.filter((c) => c < 4).sort(), [id(1, 0), id(1, 2), id(1, 3)]);
  assert.equal(t.caps[0].length, 0);
  assert.equal(t.ppeokOwner[1], 0);
  assert.equal(t.ppeokCount[0], 1);
});

test('뻑 먹기: taking the three-card stack steals a 피 (자뻑 steals 2)', () => {
  const base = {
    floor: [id(1, 0), id(1, 2), id(1, 3), id(6, 2)],
    pile: [id(7, 2), id(8, 2)],
  };
  const s = makeState({ hands: [[id(1, 1)], [id(9, 2)]], ...base, caps: [[], [id(2, 2), id(2, 3), id(3, 2)]] });
  s.ppeokOwner = s.ppeokOwner.map((_, m) => (m === 1 ? 1 : -1));
  const t = turn(s, { type: 'play', card: id(1, 1) });
  assert.ok(allEvents(t).includes('ppeokTake'));
  assert.equal(t.caps[0].length, 5); // 4 of 1월 + 1 stolen
  assert.equal(t.caps[1].length, 2);

  const s2 = makeState({ hands: [[id(1, 1)], [id(9, 2)]], ...base, caps: [[], [id(2, 2), id(2, 3), id(3, 2)]] });
  s2.ppeokOwner = s2.ppeokOwner.map((_, m) => (m === 1 ? 0 : -1));
  const t2 = turn(s2, { type: 'play', card: id(1, 1) });
  assert.ok(allEvents(t2).includes('jaPpeok'));
  assert.equal(t2.caps[0].length, 6);
});

test('쪽: card left on an empty month, flip matches it → capture both + steal', () => {
  const s = makeState({
    hands: [[id(4, 0)], [id(9, 2)]],
    floor: [id(6, 2), id(7, 2)],
    pile: [id(4, 2), id(8, 2)],
    caps: [[], [id(2, 2)]],
  });
  const t = turn(s, { type: 'play', card: id(4, 0) });
  assert.ok(allEvents(t).includes('jjok'));
  assert.ok(allEvents(t).includes('steal'));
  assert.deepEqual(t.caps[0].sort((a, b) => a - b), [id(2, 2), id(4, 0), id(4, 2)]);
});

test('따닥: two on the floor, play one, flip the fourth → capture all four + steal', () => {
  const s = makeState({
    hands: [[id(5, 0)], [id(9, 2)]],
    floor: [id(5, 1), id(5, 2), id(7, 2)],
    pile: [id(5, 3), id(8, 2)],
    caps: [[], [id(2, 2)]],
  });
  const t = turn(s, { type: 'play', card: id(5, 0), target: id(5, 1) });
  assert.ok(allEvents(t).includes('ttadak'));
  assert.equal(t.caps[0].length, 5);
});

test('쓸: clearing the floor steals a 피', () => {
  const s = makeState({
    hands: [[id(3, 0), id(10, 0)], [id(9, 2)]],
    floor: [id(3, 2), id(6, 2)],
    pile: [id(6, 3), id(8, 2), id(8, 3)],
    caps: [[], [id(2, 2)]],
  });
  const t = turn(s, { type: 'play', card: id(3, 0) });
  assert.ok(allEvents(t).includes('sseul'));
  assert.equal(t.floor.length, 0);
  assert.equal(t.caps[0].length, 5);
});

test('flip that matches two floor cards asks for a choice', () => {
  const s = makeState({
    hands: [[id(3, 0)], [id(9, 2)]],
    floor: [id(6, 0), id(6, 2), id(7, 2)],
    pile: [id(6, 3), id(8, 2)],
  });
  let t = playHand(s, { type: 'play', card: id(3, 0) });
  t = flipCard(t);
  assert.equal(t.phase, 'chooseFlip');
  t = collect(chooseFlip(t, id(6, 0)));
  assert.ok(t.caps[0].includes(id(6, 0)));
  assert.ok(t.floor.includes(id(6, 2)));
});

/** Two 피 of the same month that score the same, from the deck (not assumed by slot). */
const samePiPair = (month: number): [number, number] => {
  const pi = CARDS.filter((c) => c.month === month && c.kind === 'pi' && c.piValue === 1).map((c) => c.id);
  assert.ok(pi.length >= 2, 'month has two plain 피');
  return [pi[0], pi[1]];
};

/** Player 0 has captured enough to score and holds one card: whatever it captures, that card is the last. */
function lastCardState(opts: { caps0: number[]; pile: number[] }) {
  const A = CARDS.find((c) => c.month === 5 && c.kind !== 'pi')!.id;
  const B = CARDS.find((c) => c.month === 5 && c.id !== A && c.kind !== 'pi')!.id;
  return {
    s: makeState({ hands: [[B], [id(9, 2)]], floor: [A], pile: opts.pile, caps: [opts.caps0, []] }),
    B,
  };
}

test('마지막 패로 7점 이상을 내면 고·스톱 없이 바로 끝난다 (자동 스톱)', () => {
  const gwang = CARDS.filter((c) => c.kind === 'gwang').map((c) => c.id); // 5 광 = 15점
  const pile = CARDS.filter((c) => c.month === 10 && c.kind !== 'pi').map((c) => c.id).slice(0, 1).concat(id(11, 2), id(12, 2));
  const { s, B } = lastCardState({ caps0: gwang, pile });
  let t = playHand(s, { type: 'play', card: B });
  t = flipCard(t);
  if (t.phase === 'chooseFlip') t = chooseFlip(t, t.pending!.flipChoices[0]);
  t = collect(t);
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'win');
  assert.equal(t.result!.kind === 'win' && t.result.winner, 0);
  assert.equal(t.result!.kind === 'win' && t.result.auto, true);
});

test('마지막 패로 7점 미만이어도 상대 패가 남아 있으면 계속 진행한다', () => {
  const { s, B } = lastCardState({ caps0: [], pile: [id(10, 2), id(11, 2)] });
  let t = playHand(s, { type: 'play', card: B });
  t = flipCard(t);
  if (t.phase === 'chooseFlip') t = chooseFlip(t, t.pending!.flipChoices[0]);
  t = collect(t);
  // player 0 is out, the opponent still holds a card: the round goes on with the opponent
  assert.equal(t.phase, 'play');
  assert.equal(t.turn, 1);
  assert.equal(t.result, null);
  // the opponent plays its last card too: both out, below 7 → 나가리
  t = playHand(t, { type: 'play', card: id(9, 2) });
  t = flipCard(t);
  if (t.phase === 'chooseFlip') t = chooseFlip(t, t.pending!.flipChoices[0]);
  t = collect(t);
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'nagari');
});

test('9월 국진: 멍(열끗)과 피(쌍피)는 점수가 다르고, 선택하지 않으면 더 높은 쪽으로 센다', () => {
  const guk = 32; // 9월 국진
  const pile = [guk, id(11, 2), id(11, 3)]; // 국진 + two plain 피
  assert.equal(scoreCaptures(pile, true).counts.pi, 4); // 쌍피 2 + 피 2
  assert.equal(scoreCaptures(pile, false).counts.yeol, 1); // 멍: one 열끗
  assert.equal(scoreCaptures(pile, false).counts.pi, 2);
  assert.equal(scoreCaptures(pile).base, scoreCaptures(pile, true).base); // auto = the better reading
});

test('9월 국진을 피로 고르면 상대가 뺏을 수 있고, 멍이면 뺏을 수 없다', () => {
  const hand = CARDS.find((c) => c.month === 5 && c.kind !== 'pi')!.id;
  const flipSame = CARDS.find((c) => c.month === 5 && c.id !== hand && c.kind !== 'pi')!.id;
  const run = (gukjinPi: boolean | null) => {
    const s = { ...makeState({ hands: [[hand], [id(9, 2)]], floor: [id(7, 0)], pile: [flipSame, id(8, 2)], caps: [[], [32]] }), gukjinPi };
    return turn(s, { type: 'play', card: hand });
  };
  const toPi = run(true);
  assert.ok(toPi.caps[0].includes(32), '피 choice: the 국진 is taken');
  const toMeong = run(false);
  assert.ok(toMeong.caps[1].includes(32), 'nothing to take: 멍 keeps 국진 with its owner');
  assert.equal(toMeong.caps[0].includes(32), false);
  const auto = run(null);
  assert.ok(auto.caps[1].includes(32), 'not chosen: 국진 is not taken');
});

test('9월 국진 선택은 가진 사람이 자기 차례에 한 번만 할 수 있고, 한 번 선택하면 해당 판에서 변경할 수 없다', () => {
  const s = makeState({ hands: [[id(3, 0)], [id(9, 2)]], floor: [], pile: [id(6, 3), id(8, 2)], caps: [[32], []] });
  const asPi = setGukjinPi(s, true);
  assert.equal(asPi.gukjinPi, true);
  // 해당 판에서 한 번 선택한 뒤에는 반대로도, 같은 값으로도 변경 불가
  assert.throws(() => setGukjinPi(asPi, false), /cannot be changed/);
  assert.throws(() => setGukjinPi(asPi, true), /cannot be changed/);

  const asMeong = setGukjinPi(s, false);
  assert.equal(asMeong.gukjinPi, false);
  assert.throws(() => setGukjinPi(asMeong, true), /cannot be changed/);

  assert.throws(() => setGukjinPi({ ...s, turn: 1 }, true), /holder/);
  assert.throws(() => setGukjinPi({ ...s, phase: 'flip' }, true), /your turn/);
  assert.throws(() => setGukjinPi({ ...s, caps: [[], [32]] }, true), /holder/);
});

test('자뻑 2피 제공 조건: 쌍피(비, 똥, 피로 선택한 구 멍) 1개를 2피로 인정한다', () => {
  const base = {
    floor: [id(1, 0), id(1, 2), id(1, 3), id(6, 2)],
    pile: [id(7, 2), id(8, 2)],
  };
  const biSsang = id(12, 3); // 12월 비 쌍피
  const ddongSsang = id(11, 1); // 11월 오동(똥) 쌍피
  const gukjin = id(9, 0); // 9월 구 멍

  // 1) 상대가 쌍피 2장(똥, 비)을 가졌을 때 자뻑(2피) → 쌍피 1장만 가져감 (2장 다 뺏지 않음)
  const s1 = makeState({ hands: [[id(1, 1)], [id(9, 2)]], ...base, caps: [[], [ddongSsang, biSsang]] });
  s1.ppeokOwner[1] = 0;
  const t1 = turn(s1, { type: 'play', card: id(1, 1) });
  assert.ok(allEvents(t1).includes('jaPpeok'));
  assert.equal(t1.caps[1].length, 1, '쌍피 1개만 2피로 제공되고 나머지 쌍피 1개는 남는다');
  assert.equal(piCount(t1.caps[0]), 2 + 2); // 1월 피 2장(2피) + 쌍피 1장(2피)

  // 2) 상대가 일반피 1장 + 비 쌍피 1장(총 3피)을 가졌을 때 자뻑(2피) → 비 쌍피 1장만 가져가고 일반피는 남음
  const single = id(2, 2);
  const s2 = makeState({ hands: [[id(1, 1)], [id(9, 2)]], ...base, caps: [[], [single, biSsang]] });
  s2.ppeokOwner[1] = 0;
  const t2 = turn(s2, { type: 'play', card: id(1, 1) });
  assert.ok(t2.caps[0].includes(biSsang));
  assert.deepEqual(t2.caps[1], [single]);

  // 3) 상대가 9월 구 멍을 피로 선택한 상태에서 일반피 1장 + 구 멍 1장을 가졌을 때 자뻑(2피) → 구 멍 1개를 2피로 인정
  const s3 = { ...makeState({ hands: [[id(1, 1)], [id(9, 2)]], ...base, caps: [[], [single, gukjin]] }), gukjinPi: true };
  s3.ppeokOwner[1] = 0;
  const t3 = turn(s3, { type: 'play', card: id(1, 1) });
  assert.ok(t3.caps[0].includes(gukjin));
  assert.deepEqual(t3.caps[1], [single]);

  // 4) 자뻑(2피) + 쓸(1피) = 총 3피 조건에서 일반피 1장 + 쌍피 1장 보유 시 정확히 3피(둘 다) 제공
  const s4 = makeState({
    hands: [[id(1, 1)], [id(9, 2)]],
    floor: [id(1, 0), id(1, 2), id(1, 3), id(7, 0)],
    pile: [id(7, 2), id(8, 2)],
    caps: [[], [single, ddongSsang, biSsang]],
  });
  s4.ppeokOwner[1] = 0;
  const t4 = turn(s4, { type: 'play', card: id(1, 1) });
  assert.ok(allEvents(t4).includes('jaPpeok'));
  assert.ok(allEvents(t4).includes('sseul'));
  assert.equal(t4.caps[1].length, 1, '쌍피 1개(2피) + 일반피 1개(1피)만 제공되어 나머지 쌍피 1개는 보존된다');
});

test('마지막 순서의 뻑은 없다: 더미 마지막 패를 뒤집는 차례에는 뻑 없이 낸 패와 원래 바닥 패 2장을 가져간다', () => {
  const floorCard = id(4, 1); // 원래 바닥의 4월 초단
  const handCard = id(4, 0); // 마지막으로 내는 4월 열끗(고도리)
  const lastPileCard = id(4, 2); // 더미의 마지막 1장 (같은 4월 피)
  const gwang3 = [id(1, 0), id(3, 0), id(8, 0)]; // 3점
  const birds2 = [id(2, 0), id(8, 1)]; // 4월 열끗을 먹으면 고도리(+5점) → 총 8점 승리!

  const s = makeState({
    hands: [[handCard], []],
    floor: [floorCard, id(6, 2)],
    pile: [lastPileCard],
    caps: [[...gwang3, ...birds2], [id(10, 2)]],
  });
  s.ppeokCount = [2, 0]; // 이미 2뻑이어도 마지막 차례엔 3뻑이 되지 않아야 한다

  const t = turn(s, { type: 'play', card: handCard });
  assert.equal(allEvents(t).includes('ppeok'), false);
  assert.equal(allEvents(t).includes('triplePpeok'), false);
  assert.equal(t.ppeokCount[0], 2);
  assert.ok(t.caps[0].includes(handCard), '낸 패를 가져간다');
  assert.ok(t.caps[0].includes(floorCard), '원래 바닥 패를 가져간다');
  assert.equal(t.caps[0].includes(lastPileCard), false, '뒤집은 마지막 패는 가져가지 않는다');
  assert.ok(t.floor.includes(lastPileCard), '뒤집은 마지막 패는 바닥에 남는다');
  // 고도리 완성으로 8점 자동 스톱 승리
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'win');
  if (t.result?.kind === 'win') assert.equal(t.result.settlement.base, 8);
});

test('고 후 피를 뺏기면 뺏기기 전 피에 1장을 더 회복해야 이길 수 있다', () => {
  const hand = CARDS.find((c) => c.month === 5 && c.kind !== 'pi')!.id;
  const flipSame = CARDS.find((c) => c.month === 5 && c.id !== hand && c.kind !== 'pi')!.id;
  const victimPis = pis(3); // three single 피
  // a card of another month stays on the floor, so 쓸 does not also apply: exactly one 피 is taken
  const s = { ...makeState({ hands: [[hand], [id(9, 2)]], floor: [id(7, 0)], pile: [flipSame, id(8, 2)], caps: [[], victimPis] }), goCount: [0, 1] as [number, number] };
  // 쪽: the player takes the opponent's 피 (the opponent had called 고)
  const t = turn(s, { type: 'play', card: hand });
  assert.equal(piCount(t.caps[1]), 2);
  assert.equal(t.piLock?.[1], 4); // 3 before the loss + 1
  assert.equal(winAllowed(t, 1), false);
  // winning the 피 back to 4 lifts the requirement
  const back = { ...t, caps: [t.caps[0], [...t.caps[1], ...pis(5).slice(3)]] as [number[], number[]] };
  assert.equal(piCount(back.caps[1]), 4);
  assert.equal(winAllowed(back, 1), true);
});

test('턴 기록: 낸 패·뒤집은 패·획득한 패를 턴마다 남긴다', () => {
  const hand = CARDS.find((c) => c.month === 5 && c.kind !== 'pi')!.id;
  const flipId = CARDS.find((c) => c.month === 10 && c.kind !== 'pi')!.id;
  const s = makeState({ hands: [[hand], [id(9, 2)]], floor: [], pile: [flipId, id(8, 2)] });
  const t = turn(s, { type: 'play', card: hand });
  assert.equal(t.history?.length, 1);
  assert.deepEqual(t.history![0], { turn: s.turnNo, player: 0, played: [hand], flip: flipId, captured: [] });
});

test('마지막 턴에 낸 패와 뒤집은 패를 기록한다', () => {
  const hand = CARDS.find((c) => c.month === 5 && c.kind !== 'pi')!.id;
  const flipId = CARDS.find((c) => c.month === 10 && c.kind !== 'pi')!.id;
  const s = makeState({ hands: [[hand], [id(9, 2)]], floor: [], pile: [flipId, id(8, 2)] });
  const t = turn(s, { type: 'play', card: hand });
  assert.deepEqual([...(t.lastPlayed ?? [])].sort(), [hand, flipId].sort());
});

test('같은 피 두 장: 손패로 낼 때 고르지 않고 하나를 자동으로 가져간다', () => {
  const [a, b] = samePiPair(3);
  const hand = CARDS.find((c) => c.month === 3 && c.id !== a && c.id !== b)!.id;
  const s = makeState({ hands: [[hand], [id(9, 2)]], floor: [a, b], pile: [id(6, 3), id(8, 2)] });
  // no target given: the engine picks the first of the two equal 피
  const t = playHand(s, { type: 'play', card: hand });
  assert.equal(t.phase, 'flip');
  assert.equal(t.pending!.handTarget, a);
  // the game lists only one such move, so the AI and the player see the same single choice
  assert.equal(handActions(s).filter((x) => x.type === 'play' && x.card === hand).length, 1);
});

test('같은 피 두 장: 뒤집은 패가 맞을 때 선택창 없이 하나를 가져간다', () => {
  const [a, b] = samePiPair(6);
  const hand = CARDS.find((c) => c.month === 5)!.id;
  const flipCardId = CARDS.find((c) => c.month === 6 && c.kind !== 'pi')!.id;
  const s = makeState({ hands: [[hand], [id(9, 2)]], floor: [a, b], pile: [flipCardId, id(8, 2)] });
  let t = playHand(s, { type: 'play', card: hand });
  t = flipCard(t);
  assert.notEqual(t.phase, 'chooseFlip');
  assert.equal(t.phase, 'collect');
  t = collect(t);
  assert.ok(t.caps[0].includes(flipCardId));
  assert.equal(t.caps[0].filter((c) => c === a || c === b).length, 1);
});

test('피와 쌍피가 맞을 때는 여전히 선택창이 뜬다', () => {
  const double = CARDS.find((c) => c.kind === 'pi' && c.piValue === 2)!;
  const m = double.month;
  const plain = CARDS.find((c) => c.month === m && c.kind === 'pi' && c.piValue === 1)!.id;
  const hand = CARDS.find((c) => c.month !== m && c.kind !== 'pi')!.id;
  const flipCardId = CARDS.find((c) => c.month === m && c.kind !== 'pi')!.id;
  const s = makeState({ hands: [[hand], [id(9, 2)]], floor: [plain, double.id], pile: [flipCardId, id(8, 2)] });
  let t = playHand(s, { type: 'play', card: hand });
  t = flipCard(t);
  assert.equal(t.phase, 'chooseFlip');
});

test('폭탄: three in hand + one on the floor → take four, steal, ×2, two dummy turns', () => {
  const s = makeState({
    hands: [[id(7, 0), id(7, 1), id(7, 2), id(1, 0)], [id(9, 2), id(9, 3)]],
    floor: [id(7, 3), id(6, 2)],
    pile: [id(11, 2), id(8, 2), id(8, 3), id(10, 2)],
    caps: [[], [id(2, 2)]],
  });
  const acts = handActions(s);
  assert.ok(acts.some((a) => a.type === 'bomb'));
  const t = turn(s, { type: 'bomb', month: 7 });
  assert.equal(t.shakes[0], 1);
  assert.equal(t.dummies[0], 2);
  assert.equal(t.hands[0].length, 1);
  assert.ok(t.caps[0].includes(id(2, 2)));
  assert.equal(t.caps[0].filter((c) => c >= 24 && c < 28).length, 4);
});

test('고 then 스톱 needs a higher score; pile exhausted without stop is 나가리', () => {
  const winnerCaps = [id(1, 0), id(3, 0), id(8, 0), id(2, 0), id(4, 0)]; // 3광 3 + 고도리 2/3
  const s = makeState({
    hands: [[id(8, 1), id(5, 2)], [id(9, 2), id(9, 3)]],
    floor: [id(8, 2), id(6, 2)],
    pile: [id(10, 2), id(10, 3), id(11, 2), id(11, 3)],
    caps: [winnerCaps, [id(12, 3)]],
  });
  let t = turn(s, { type: 'play', card: id(8, 1) }); // 고도리 → 8점
  assert.equal(t.phase, 'goStop');
  t = declareGo(t);
  assert.equal(t.goCount[0], 1);
  assert.equal(t.goScore[0], 8);
  t = turn(t, { type: 'play', card: id(9, 2) });
  assert.equal(t.phase, 'play');
  assert.equal(t.turn, 0);
  t = turn(t, { type: 'play', card: id(5, 2) }); // last card of the player, 8 points → the round ends at once
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'win');

  // stop right away
  const t2 = declareStop(turn(s, { type: 'play', card: id(8, 1) }));
  assert.equal(t2.result?.kind, 'win');
});

test('pile exhausted while players still hold cards: 나가리 (below 7 points)', () => {
  const s = makeState({
    hands: [[id(5, 2), id(6, 0)], [id(9, 2), id(9, 3)]],
    floor: [id(8, 2)],
    pile: [id(10, 2)], // the last pile card is flipped by this move
    caps: [[id(12, 3)], []],
  });
  const t = turn(s, { type: 'play', card: id(5, 2) });
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'nagari');
});

test('더미가 다 떨어질 때까지 아무도 스톱하지 않으면 7점 이상이어도 나가리', () => {
  const fiveGwang = [id(1, 0), id(3, 0), id(8, 0), id(11, 0), id(12, 0)]; // 15점
  const s = makeState({ hands: [[id(5, 2), id(6, 0)], [id(9, 2)]], floor: [], pile: [id(10, 2)], caps: [fiveGwang, []] });
  const t = turn(s, { type: 'play', card: id(5, 2) }); // the last deck card is flipped: no one stopped
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'nagari');
});

test('총통: four of a month in an opening hand wins at once', () => {
  let found = false;
  for (let seed = 1; seed < 4000 && !found; seed++) {
    const s = createGame(mulberry32(seed));
    if (s.phase === 'over') {
      found = true;
      assert.equal(s.result?.kind, 'win');
      if (s.result?.kind === 'win') assert.equal(s.result.settlement.total, 10);
    }
  }
  assert.ok(found, 'expected a 총통 deal within the seeds tried');
});

test('AI vs AI: full games finish without errors at every level', () => {
  let wins = 0;
  let nagari = 0;
  for (let g = 0; g < 40; g++) {
    const rand = mulberry32(1000 + g);
    const lv = g % 5;
    const s = playOut(createGame(rand, (g % 2) as 0 | 1), [lv, 4 - lv], rand);
    assert.equal(s.phase, 'over', `game ${g} did not finish`);
    const all = [...s.hands[0], ...s.hands[1], ...s.floor, ...s.pile, ...s.caps[0], ...s.caps[1]];
    assert.equal(new Set(all).size, 48);
    assert.equal(all.length, 48);
    if (s.result?.kind === 'win') {
      wins++;
      assert.ok(s.result.settlement.total >= 7 || s.result.settlement.chongtong);
    } else nagari++;
  }
  assert.equal(wins + nagari, 40);
});

test('AI strength: 전문가 beats 입문 clearly over many games', () => {
  let strong = 0;
  let weak = 0;
  for (let g = 0; g < 60; g++) {
    const rand = mulberry32(5000 + g);
    const strongSide = (g % 2) as 0 | 1;
    const levels: [number, number] = strongSide === 0 ? [4, 0] : [0, 4];
    const s = playOut(createGame(rand, (g % 2) as 0 | 1), levels, rand);
    if (s.result?.kind === 'win') {
      if (s.result.winner === strongSide) strong += s.result.settlement.total;
      else weak += s.result.settlement.total;
    }
  }
  assert.ok(strong > weak * 1.5, `expected the expert to out-score the beginner (${strong} vs ${weak})`);
});

test('첫뻑 and 연뻑: bonus points, paid to the winner after the multipliers', () => {
  let s = makeState({
    hands: [[id(1, 0), id(2, 0)], [id(9, 2), id(10, 2)]],
    floor: [id(1, 2), id(2, 2), id(6, 2)],
    pile: [id(1, 3), id(7, 2), id(2, 3), id(8, 2)],
  });
  s = turn(s, { type: 'play', card: id(1, 0) });
  assert.ok(allEvents(s).includes('ppeok'));
  assert.ok(allEvents(s).includes('firstPpeok'));
  assert.deepEqual(s.bonus, [3, 0]);
  s = turn(s, { type: 'play', card: id(9, 2) }); // AI: nothing special
  assert.equal(s.ppeokStreak[1], 0);
  s = turn(s, { type: 'play', card: id(2, 0) }); // second own turn in a row with a 뻑
  assert.ok(allEvents(s).includes('chainPpeok'));
  assert.ok(!allEvents(s).includes('firstPpeok'));
  assert.deepEqual(s.bonus, [8, 0]);
  assert.equal(s.ppeokCount[0], 2);

  // a 뻑 that is neither on the first turn nor consecutive earns nothing extra
  let q = makeState({
    hands: [[id(1, 0), id(2, 0)], [id(9, 2), id(10, 2)]],
    floor: [id(1, 2), id(6, 2)],
    pile: [id(7, 2), id(8, 2), id(1, 3), id(11, 2)],
  });
  q = turn(q, { type: 'play', card: id(2, 0) });
  q = turn(q, { type: 'play', card: id(9, 2) });
  q = turn(q, { type: 'play', card: id(1, 0) });
  assert.ok(allEvents(q).includes('ppeok'));
  assert.deepEqual(q.bonus, [0, 0]);

  // settlement adds the bonus after the multipliers, then applies the stake
  const w = makeState({ hands: [[], []], floor: [], pile: [], caps: [[id(1, 0), id(3, 0), id(8, 0), ...pis(10)], [id(11, 2)]] });
  w.bonus = [3, 5];
  const r = settle(w, 0);
  assert.equal(r.bonus, 3);
  assert.equal(r.total, 4 * 2 * 2 + 3); // 피박 · 광박, then +3
  w.stake = 2;
  assert.equal(settle(w, 0).total, (4 * 2 * 2 + 3) * 2);
});

test('3뻑: the third 뻑 of a game wins on the spot', () => {
  const s = makeState({
    hands: [[id(4, 0), id(5, 0)], [id(9, 2), id(10, 2)]],
    floor: [id(4, 2), id(6, 2)],
    pile: [id(4, 3), id(7, 2), id(8, 2), id(11, 2)],
  });
  s.ppeokCount = [2, 0];
  s.turnsPlayed = [4, 4];
  s.bonus = [3, 0];
  s.stake = 2;
  const t = turn(s, { type: 'play', card: id(4, 0) });
  assert.ok(allEvents(t).includes('triplePpeok'));
  assert.equal(t.phase, 'over');
  assert.equal(t.result?.kind, 'win');
  if (t.result?.kind === 'win') {
    assert.equal(t.result.winner, 0);
    assert.equal(t.result.settlement.triplePpeok, 10);
    assert.equal(t.result.settlement.total, (10 + 3) * 2);
  }
});

test('나가리 배판: the next game after a draw counts double (up to ×8)', () => {
  const s = makeState({ hands: [[], []], floor: [], pile: [] });
  const over: GsState = { ...s, phase: 'over', result: { kind: 'nagari' } };
  assert.equal(nextStake(over), 2);
  assert.equal(nextStake({ ...over, stake: 4 }), 8);
  assert.equal(nextStake({ ...over, stake: 8 }), 8);
  const won = playOut(createGame(mulberry32(3)), [3, 3], mulberry32(4));
  if (won.result?.kind === 'win') assert.equal(nextStake(won), 1);
  assert.equal(createGame(mulberry32(5), 0, 4).stake, 4);
  assert.equal(createGame(mulberry32(5), 0, 3).stake, 1); // only 1 · 2 · 4 · 8
});

test('saved sessions: v1 saves are migrated, broken ones rejected', () => {
  let s = createGame(mulberry32(11));
  if (s.phase === 'over') s = createGame(mulberry32(12));
  s = turn(s, aiChooseAction(s, 3, mulberry32(1)));
  if (s.phase === 'play') s = turn(s, aiChooseAction(s, 3, mulberry32(2)));
  const saved = JSON.parse(JSON.stringify(toSave(s)));
  assert.ok(isValidState(saved));
  assert.deepEqual(migrateState(saved)?.turnsPlayed, s.turnsPlayed);

  const v1 = { ...saved, v: 1 };
  for (const k of ['turnsPlayed', 'ppeokStreak', 'bonus', 'stake']) delete v1[k];
  assert.equal(isValidState(v1), false);
  const up = migrateState(v1);
  assert.ok(up);
  assert.equal(up!.v, 2);
  assert.equal(up!.stake, 1);
  assert.deepEqual(up!.bonus, [0, 0]);
  assert.equal(up!.turnsPlayed[0] + up!.turnsPlayed[1], s.turnNo - 1);

  assert.equal(migrateState(null), null);
  assert.equal(migrateState({ v: 3 }), null);
  assert.equal(migrateState({ ...saved, stake: 3 }), null);
  assert.equal(migrateState({ ...saved, floor: [...saved.floor, saved.hands[0][0]] }), null);
});

test('rollout simulator matches the engine move for move', () => {
  const norm = (f: R.Fs) =>
    JSON.stringify([
      f.turn,
      f.phase,
      f.hands.map((h) => h.slice().sort((a, b) => a - b)),
      f.floor.map((x) => x.slice().sort((a, b) => a - b)),
      f.pile.slice(f.pileAt),
      f.st,
      f.capM,
      f.ppOwner,
      f.ppCount,
      f.goCount,
      f.goScore,
      f.shakes,
      f.dummies,
      f.turnsPlayed,
      f.ppStreak,
      f.bonus,
      f.winner,
      f.total,
    ]);
  let checks = 0;
  for (let g = 0; g < 400; g++) {
    const rand = mulberry32(900 + g);
    let s = createGame(rand, (g % 2) as 0 | 1, [1, 2, 4][g % 3]);
    while (s.phase !== 'over') {
      if (s.gukjinPi == null && (s.phase === 'play' || s.phase === 'goStop') && s.caps[s.turn].includes(32) && rand() < 0.5) {
        const choice = rand() < 0.5;
        if (canSetGukjinPi(s, choice)) s = setGukjinPi(s, choice);
      }
      const f = R.fromState(s);
      let t: GsState;
      if (s.phase === 'play') {
        const acts = handActions(s);
        const a = acts[Math.floor(rand() * acts.length)];
        t = flipCard(playHand(s, a));
        if (t.phase === 'chooseFlip') t = chooseFlip(t, Math.min(...t.pending!.flipChoices));
        t = collect(t);
        R.fsTurn(f, R.fromHandAction(a), (_f, _F, ch) => Math.min(...ch));
      } else {
        const go = rand() < 0.6;
        t = go ? declareGo(s) : declareStop(s);
        if (go) R.fsGo(f);
        else R.fsStop(f);
      }
      assert.equal(norm(f), norm(R.fromState(t)), `game ${g} turn ${s.turnNo}`);
      checks++;
      s = t;
    }
  }
  assert.ok(checks > 5000);
});

test('힌트: suggests a legal move', () => {
  for (let seed = 1; seed < 40; seed++) {
    let s = createGame(mulberry32(seed));
    for (let i = 0; i < 6 && s.phase === 'play'; i++) {
      const h = aiHint(s);
      assert.ok(h);
      assert.ok(
        handActions(s).some((a) => JSON.stringify(a) === JSON.stringify(h)),
        `hint ${JSON.stringify(h)} not among legal actions`,
      );
      s = turn(s, h!);
      if (s.phase === 'goStop') s = declareStop(s);
    }
  }
  assert.equal(aiHint({ ...createGame(mulberry32(2)), phase: 'goStop' }), null);
});

test('AI ladder: each searching level out-scores the one below on the same deals', () => {
  const duel = (hi: number, lo: number, games: number) => {
    let net = 0;
    for (let g = 0; g < games; g++) {
      const deal = createGame(mulberry32(7000 + (g >> 1)), ((g >> 1) % 2) as 0 | 1);
      const hiSeat = (g % 2) as 0 | 1;
      const levels: [number, number] = hiSeat === 0 ? [hi, lo] : [lo, hi];
      const s = playOut(deal, levels, mulberry32(g + 1));
      if (s.result?.kind === 'win') net += s.result.winner === hiSeat ? s.result.settlement.total : -s.result.settlement.total;
    }
    return net / games;
  };
  assert.ok(duel(3, 2, 120) > 0, '고급 should beat 중급');
});

test('AI move time stays well under 300 ms', () => {
  SEARCH.fixed = false;
  const rand = mulberry32(77);
  let s = createGame(rand);
  if (s.phase === 'over') s = createGame(mulberry32(78));
  const t0 = performance.now();
  aiChooseAction(s, 4, rand);
  const dt = performance.now() - t0;
  assert.ok(dt < 300, `expert move took ${dt.toFixed(1)} ms`);
  assert.ok(['go', 'stop'].includes(aiGoStop({ ...s, phase: 'goStop' }, 4, rand)));
});
