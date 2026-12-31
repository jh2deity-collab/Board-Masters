/*
 * 고스톱 AI — five strengths (CARD_LEVELS.gostop, index 0–4).
 *
 *  Lv.1 입문   plays a matching card if it notices one (often doesn't), picks targets at random, 고 recklessly.
 *  Lv.2 초급   greedy: values the cards it captures this turn (광 > 열끗/띠 > 피), simple 고/스톱.
 *  Lv.3 중급   + denies the opponent's sets (고도리, 단, 광), avoids leaving valuable cards on the floor,
 *              reads 고/스톱 risk from the opponent's score.
 *  Lv.4 고급   "card sense": card memory (which months are dead or live, how likely the pile is to flip
 *              each month → 뻑 / 쪽 / 따닥 odds), every card valued by set progress for both sides
 *              (denial of 홍단·청단·초단·고도리·광), 피박 guard, deferring captures nobody else can make,
 *              always shakes, judges 폭탄; 고/스톱 by turns left and the opponent's score.
 *  Lv.5 전문가 determinized Monte-Carlo search: the best card-sense moves are played to the end of
 *              the game over hundreds of sampled deals of the unseen cards (opponent hand + pile,
 *              common random numbers, early pruning); a move overrules the card-sense favourite only
 *              on a clear edge. 고/스톱 and two-way flips are searched the same way. Rollouts run on
 *              a fast mutable mirror of the engine (rollout.ts). Capped at ~200 ms a decision.
 *
 * The AI never peeks: it only uses its own hand, the floor and both capture piles. Sampled deals
 * are drawn from the cards it cannot see.
 */
import {
  CARDS,
  GUKJIN,
  type GsState,
  type HandAction,
  type Player,
  canSetGukjinPi,
  chooseFlip,
  collect,
  declareGo,
  declareStop,
  flipCard,
  handActions,
  monthOf,
  piCount,
  playHand,
  scoreCaptures,
  settle,
  unknownFor,
} from './engine.ts';
import {
  type Fs,
  type FsAction,
  cloneFs,
  fromState,
  fsGo,
  fsNet,
  fsStop,
  fsTurn,
  playoutFs,
  redeal,
  senseChoose,
  senseFlip,
  senseGo,
  senseRanked,
  toHandAction,
} from './rollout.ts';

/* ------------------------------------------------------------------ */
/* Lv.1–3: the classic heuristic                                       */
/* ------------------------------------------------------------------ */

interface Profile {
  /** Probability of a purely random choice. */
  blunder: number;
  /** Random noise added to evaluations. */
  noise: number;
  denial: number;
  risk: number;
  /** Treat sets as dead when the opponent already holds one of their cards. */
  deadSets: boolean;
}

const PROFILES: Profile[] = [
  { blunder: 0.55, noise: 2.5, denial: 0, risk: 0, deadSets: false },
  { blunder: 0.12, noise: 1.1, denial: 0, risk: 0, deadSets: false },
  { blunder: 0.03, noise: 0.5, denial: 0.55, risk: 0.6, deadSets: true },
];

const SETS = {
  godori: [4, 12, 29],
  hong: [1, 5, 9],
  cheong: [21, 33, 37],
  cho: [13, 17, 25],
};
const GWANGS = [0, 8, 28, 40, 44];

/**
 * Heuristic worth of a capture pile, in points: real points plus progress towards sets.
 * `opp` is the other side's captures (for dead-set detection).
 */
export function potential(caps: readonly number[], opp: readonly number[] | null): number {
  const s = scoreCaptures(caps);
  let v = s.base;
  const has = new Set(caps);
  const oppHas = opp ? new Set(opp) : null;
  const alive = (ids: number[]) => !oppHas || !ids.some((id) => oppHas.has(id));

  const g = s.counts.gwang;
  if (g < 3) {
    const oppG = oppHas ? GWANGS.filter((id) => oppHas.has(id)).length : 0;
    if (oppG <= 2) v += [0, 0.7, 1.9][g] * (oppG === 2 ? 0.4 : 1);
  } else if (g < 5) v += 0.6;
  for (const ids of Object.values(SETS)) {
    const c = ids.filter((id) => has.has(id)).length;
    if (c < 3 && alive(ids)) v += [0, 0.45, 1.6][c];
  }
  const y = s.counts.yeol;
  if (y < 5) v += y * 0.3;
  else v += 0.4;
  const t = s.counts.tti;
  if (t < 5) v += t * 0.3;
  else v += 0.4;
  const pi = s.counts.pi;
  if (pi < 10) v += pi * 0.24;
  else v += 0.5;
  return v;
}

/** Simple per-card worth for the weakest levels. */
function cardWorth(id: number): number {
  const c = CARDS[id];
  if (c.kind === 'gwang') return c.bi ? 2.5 : 3.5;
  if (c.kind === 'yeol') return c.godori ? 2.6 : c.gukjin ? 2.2 : 1.8;
  if (c.kind === 'tti') return c.tti === 'plain' ? 1.3 : 1.8;
  return c.piValue === 2 ? 2 : 1;
}

/** Chance the opponent gets to take a floor month before we move again. */
function grabChance(unknownOfMonth: number, unknownTotal: number, oppHand: number): number {
  if (unknownOfMonth <= 0 || unknownTotal <= 0) return 0;
  // P(at least one of the month's unknown cards is in the opponent's hand or is their flip)
  const draws = Math.min(unknownTotal, oppHand + 1);
  let miss = 1;
  for (let i = 0; i < draws; i++) miss *= Math.max(0, (unknownTotal - unknownOfMonth - i) / (unknownTotal - i));
  return 1 - miss;
}

/** Evaluate a (hand-part-only) result for player `p` relative to the start-of-turn state. */
function evaluate(before: GsState, after: GsState, p: Player, prof: Profile, unknown: number[]): number {
  const o = (1 - p) as Player;
  const dead = prof.deadSets;
  const gain = potential(after.caps[p], dead ? after.caps[o] : null) - potential(before.caps[p], dead ? before.caps[o] : null);
  const oppBefore = potential(before.caps[o], dead ? before.caps[p] : null);
  const oppAfter = potential(after.caps[o], dead ? after.caps[p] : null);
  let v = gain - (oppAfter - oppBefore) * (prof.denial > 0 ? 1 : 0.5);

  if (prof.denial > 0) {
    // cards we took that the opponent wanted
    const taken = after.caps[p].filter((id) => !before.caps[p].includes(id));
    if (taken.length) {
      const withTaken = potential([...before.caps[o], ...taken], before.caps[p]);
      v += prof.denial * 0.5 * (withTaken - oppBefore);
    }
  }

  if (prof.risk > 0) {
    // what we leave on the floor for the opponent
    const known = new Set(after.floor);
    const unk = unknown.filter((id) => !known.has(id));
    const oppHand = after.hands[o].length;
    const months = new Map<number, number[]>();
    for (const id of after.floor) {
      const m = monthOf(id);
      const arr = months.get(m) ?? [];
      arr.push(id);
      months.set(m, arr);
    }
    const oppNow = potential(after.caps[o], after.caps[p]);
    for (const [m, ids] of months) {
      const um = unk.filter((id) => monthOf(id) === m).length;
      const chance = grabChance(um, unk.length, oppHand);
      if (chance <= 0) continue;
      const grabbed = ids.length === 2 ? [ids[0]] : ids; // with two on the floor they take the better one
      let worth = potential([...after.caps[o], ...grabbed], after.caps[p]) - oppNow + 0.35;
      if (ids.length === 3) worth += 1.2; // a 뻑 stack also steals 피
      v -= prof.risk * chance * Math.max(0, worth);
      if (ids.length >= 3 && after.ppeokOwner[m] === p) v -= 0.3;
    }
    if (after.floor.length === 0) v += 0.4;
  }

  // a score that lets us stop is worth more than its face value
  const myBase = scoreCaptures(after.caps[p], after.gukjinPi).base;
  if (myBase >= 7 && before.goCount[p] === 0) v += 1.5;
  // multipliers only pay if we win
  v += (after.shakes[p] - before.shakes[p]) * 0.9;
  return v;
}

function classicFlipChoice(s: GsState, prof: Profile): number {
  const p = s.turn;
  const o = (1 - p) as Player;
  const choices = s.pending!.flipChoices;
  let best = choices[0];
  let bestV = -Infinity;
  for (const id of choices) {
    let v = potential([...s.caps[p], id], s.caps[o]);
    if (prof.denial > 0) v += prof.denial * 0.5 * potential([...s.caps[o], id], s.caps[p]);
    if (v > bestV) {
      bestV = v;
      best = id;
    }
  }
  return best;
}

/** Hand part of a move only (no flip). */
function handOnlyResult(s: GsState, action: HandAction): GsState {
  const t = playHand(s, action);
  const pend = t.pending!;
  const p = t.turn;
  const m = pend.handMonth;
  let captured: number[] = [];
  if (pend.laid.length === 3) captured = t.floor.filter((id) => monthOf(id) === m);
  else if (pend.hand !== null) {
    if (pend.k === 1 || pend.k === 3) captured = t.floor.filter((id) => monthOf(id) === m);
    else if (pend.k === 2) captured = [pend.hand, pend.handTarget!];
  }
  const out: GsState = { ...t, floor: t.floor.filter((id) => !captured.includes(id)), caps: [t.caps[0].slice(), t.caps[1].slice()] };
  out.caps[p].push(...captured);
  if (pend.laid.length === 3 || (pend.k === 3 && t.ppeokOwner[m] !== -1)) {
    // roughly one stolen 피
    const o = 1 - p;
    const pi = out.caps[o].find((id) => CARDS[id].kind === 'pi');
    if (pi !== undefined) {
      out.caps[o] = out.caps[o].filter((id) => id !== pi);
      out.caps[p].push(pi);
    }
  }
  return out;
}

function classicAction(s: GsState, level: number, rand: () => number): HandAction {
  const prof = PROFILES[level];
  const actions = handActions(s);
  const p = s.turn;
  const hand = s.hands[p];

  if (level <= 0) {
    // 입문: grabs a match when it happens to notice one
    const matching = actions.filter((a) => a.type === 'play' && s.floor.some((f) => monthOf(f) === monthOf(a.card)));
    const nonDummy = actions.filter((a) => a.type !== 'dummy');
    const pool = matching.length && rand() > prof.blunder ? matching : nonDummy.length ? nonDummy : actions;
    return pool[Math.floor(rand() * pool.length)];
  }
  if (rand() < prof.blunder) {
    const pool = actions.filter((a) => a.type !== 'dummy');
    const list = pool.length ? pool : actions;
    return list[Math.floor(rand() * list.length)];
  }

  if (level === 1) {
    // 초급: greedy on the face value of this turn's capture
    let best = actions[0];
    let bestV = -Infinity;
    for (const a of actions) {
      const after = handOnlyResult(s, a);
      const taken = after.caps[p].filter((id) => !s.caps[p].includes(id));
      let v = taken.reduce((acc, id) => acc + cardWorth(id), 0);
      if (a.type === 'play' && taken.length === 0) v -= cardWorth(a.card) * 0.3; // giving it away
      if (a.type === 'dummy') v = 0.2;
      if (a.type === 'play' && a.shake) v += 0.5;
      v += (rand() - 0.5) * prof.noise;
      if (v > bestV) {
        bestV = v;
        best = a;
      }
    }
    return best;
  }

  // 중급
  const unknown = unknownFor(s, p);
  let best = actions[0];
  let bestV = -Infinity;
  for (const a of actions) {
    let v = evaluate(s, handOnlyResult(s, a), p, prof, unknown);
    if (a.type === 'dummy') v -= hand.length > 0 ? 0.15 : 0;
    v += (rand() - 0.5) * prof.noise;
    if (v > bestV) {
      bestV = v;
      best = a;
    }
  }
  return best;
}

function classicGoStop(s: GsState, level: number, rand: () => number): 'go' | 'stop' {
  const p = s.turn;
  const o = (1 - p) as Player;
  const turnsLeft = s.hands[p].length + s.dummies[p];
  const opp = scoreCaptures(s.caps[o], s.gukjinPi).base;
  const goes = s.goCount[p];
  if (level <= 0) return rand() < 0.75 ? 'go' : 'stop';
  if (level === 1) return goes < 2 && opp < 4 && turnsLeft >= 2 && rand() < 0.7 ? 'go' : 'stop';
  return goes < 3 && opp <= 3 && turnsLeft >= 3 ? 'go' : 'stop';
}

/* ------------------------------------------------------------------ */
/* Lv.4–5: Monte-Carlo search over sampled deals                        */
/* ------------------------------------------------------------------ */

export interface Budget {
  /** Soft time limit; the search stops at the first check past it (after `minDets`). */
  ms: number;
  minDets: number;
  maxDets: number;
}

/**
 * Search settings. `fixed` (simulations only) ignores the clock and always samples `maxDets`
 * deals, so results do not depend on machine load.
 */
export const SEARCH = {
  fixed: false,
  /** 전문가 move search: the best `topK` card-sense moves are played out. */
  play: { ms: 180, minDets: 32, maxDets: 2000 } as Budget,
  topK: 4,
  /** Paired z-score a searched move needs to overrule the card-sense favourite. */
  zMove: 1.0,
  goFull: { ms: 120, minDets: 80, maxDets: 3000 } as Budget,
  /** z-score needed to overrule the quick 고/스톱 rule. */
  zGo: 0.5,
  flip: { ms: 60, minDets: 16, maxDets: 600 } as Budget,
  /** Hard ceiling: never search longer than this, whatever minDets says. */
  hardMs: 260,
};

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Play each candidate out on the same sampled deals (common random numbers) and return the
 * winner. Candidate 0 is the prior favourite: another candidate replaces it only when its paired
 * advantage clears `z` standard errors. Clearly worse candidates are dropped along the way.
 */
function mcPick<T>(n: number, sample: () => T, run: (i: number, deal: T) => number, b: Budget, z: number): number {
  if (n <= 1) return 0;
  const vals: number[][] = Array.from({ length: n }, () => []);
  let alive = Array.from({ length: n }, (_, i) => i);
  const mean = (i: number) => vals[i].reduce((x, y) => x + y, 0) / vals[i].length;
  /** Paired advantage of a over b: [mean, standard error]. */
  const paired = (a: number, c: number): [number, number] => {
    const va = vals[a];
    const vc = vals[c];
    const L = Math.min(va.length, vc.length);
    let s1 = 0;
    let s2 = 0;
    for (let j = 0; j < L; j++) {
      const d = va[j] - vc[j];
      s1 += d;
      s2 += d * d;
    }
    const m = s1 / L;
    return [m, Math.sqrt(Math.max(0, s2 / L - m * m) / L)];
  };
  const t0 = now();
  for (let det = 0; det < b.maxDets; det++) {
    if (!SEARCH.fixed && det > 0) {
      const dt = now() - t0;
      if ((det >= b.minDets && dt > b.ms) || dt > SEARCH.hardMs) break;
    }
    const deal = sample();
    for (const i of alive) vals[i].push(run(i, deal));
    if (alive.length > 1 && det >= 23 && det % 8 === 7) {
      let best = alive[0];
      for (const i of alive) if (mean(i) > mean(best)) best = i;
      alive = alive.filter((i) => {
        if (i === best) return true;
        const [m, se] = paired(best, i);
        return m < 3 * se + 0.02;
      });
      if (alive.length === 1) break;
    }
  }
  let best = alive[0];
  for (const i of alive) if (mean(i) > mean(best)) best = i;
  if (best === 0 || !alive.includes(0)) return best;
  const [m, se] = paired(best, 0);
  return m > z * se ? best : 0;
}

const flipBySense = (f: Fs, F: number, ch: number[]) => senseFlip(f, F, ch);

/** 전문가 move: the top card-sense candidates, each played out over sampled deals. */
export function searchMoveFs(f: Fs, rand: () => number, b: Budget = SEARCH.play, topK = SEARCH.topK, z = SEARCH.zMove): FsAction {
  const ranked = senseRanked(f);
  const cands = ranked.slice(0, topK).map((r) => r.a);
  if (cands.length === 1) return cands[0];
  const p = f.turn;
  const i = mcPick(
    cands.length,
    () => redeal(f, rand),
    (i, d) => {
      const g = cloneFs(d);
      fsTurn(g, cands[i], flipBySense);
      playoutFs(g);
      return fsNet(g, p);
    },
    b,
    z,
  );
  return cands[i];
}

/** 고 (true) or 스톱, judged by playing the 고 out against the exact 스톱 value. */
export function searchGoFs(f: Fs, rand: () => number, b: Budget, z = SEARCH.zGo): boolean {
  const p = f.turn;
  const stopped = cloneFs(f);
  fsStop(stopped);
  const stopNow = fsNet(stopped, p);
  const rule = senseGo(f);
  // candidate 0 is the quick rule's answer; 1 is the other choice
  const choice = [rule, !rule];
  const i = mcPick(
    2,
    () => redeal(f, rand),
    (i, d) => {
      if (!choice[i]) return stopNow;
      const g = cloneFs(d);
      fsGo(g);
      playoutFs(g);
      return fsNet(g, p);
    },
    b,
    z,
  );
  return choice[i];
}

/** Same as redeal, at the engine level (mid-turn decisions). */
function determinize(s: GsState, p: Player, rand: () => number): GsState {
  const o = (1 - p) as Player;
  const unk = unknownFor(s, p);
  for (let i = unk.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = unk[i];
    unk[i] = unk[j];
    unk[j] = t;
  }
  const h = s.hands[o].length;
  const hands: [number[], number[]] = [s.hands[0], s.hands[1]];
  hands[o] = unk.slice(0, h);
  return { ...s, hands, pile: unk.slice(h), log: [] };
}

/** The card-sense choice, as an engine action. */
function senseAction(s: GsState): HandAction {
  return toHandAction(senseChoose(fromState(s)));
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

const lvOf = (level: number) => Math.max(0, Math.min(4, Math.round(level)));

/** Pick the AI's move for the current turn (phase 'play'). */
export function aiChooseAction(s: GsState, level: number, rand: () => number = Math.random): HandAction {
  const lv = lvOf(level);
  const actions = handActions(s);
  if (actions.length === 0) throw new Error('no legal action');
  if (lv <= 2) return classicAction(s, lv, rand);
  if (actions.length === 1) return actions[0];
  if (lv === 3 || s.pile.length === 0) return senseAction(s);
  return toHandAction(searchMoveFs(fromState(s), rand));
}

/** Which floor card the flipped card should take (phase 'chooseFlip'). */
export function aiChooseFlip(s: GsState, level: number, rand: () => number = Math.random): number {
  const lv = lvOf(level);
  const choices = s.pending!.flipChoices;
  if (lv <= 0) return choices[Math.floor(rand() * choices.length)];
  if (lv === 1) return cardWorth(choices[0]) >= cardWorth(choices[1]) ? choices[0] : choices[1];
  if (lv === 2) return classicFlipChoice(s, PROFILES[2]);
  const quick = senseFlip(fromState({ ...s, phase: 'play' }), s.pending!.flip!, choices);
  if (lv === 3 || s.pile.length === 0) return quick;
  const p = s.turn;
  const order = quick === choices[0] ? choices : [choices[1], choices[0]];
  const i = mcPick(
    order.length,
    () => determinize(s, p, rand),
    (i, d) => {
      const f = fromState(collect(chooseFlip(d, order[i])));
      playoutFs(f);
      return fsNet(f, p);
    },
    SEARCH.flip,
    SEARCH.zMove,
  );
  return order[i];
}

/** 고 or 스톱 (phase 'goStop'). */
export function aiGoStop(s: GsState, level: number, rand: () => number = Math.random): 'go' | 'stop' {
  const lv = lvOf(level);
  const p = s.turn;
  const turnsLeft = s.hands[p].length + s.dummies[p];
  if (turnsLeft === 0 || s.pile.length === 0) return 'stop';
  if (lv <= 2) return classicGoStop(s, lv, rand);
  const f = fromState(s);
  if (lv === 3) return senseGo(f) ? 'go' : 'stop';
  return searchGoFs(f, rand, SEARCH.goFull) ? 'go' : 'stop';
}

/**
 * Strategic one-time 9월 구 멍(국진) decision for AI:
 * returns true (피/쌍피), false (멍/열끗), or null (keep flexible until a clearer turn).
 */
export function aiChooseGukjin(s: GsState, level: number, rand: () => number = Math.random): boolean | null {
  const p = s.turn;
  const okPi = canSetGukjinPi(s, true);
  const okMeong = canSetGukjinPi(s, false);
  if (!okPi && !okMeong) return null;
  if (okPi && !okMeong) return true;
  if (!okPi && okMeong) return false;

  const lv = lvOf(level);
  const caps = s.caps[p];
  const yeolOther = caps.filter((id) => id !== GUKJIN && CARDS[id].kind === 'yeol').length;
  const plainPi = piCount(caps, false);
  const singlePi = caps.filter((id) => CARDS[id].kind === 'pi' && CARDS[id].piValue === 1).length;
  const turnsLeft = s.hands[p].length + s.dummies[p];

  if (s.phase === 'goStop') {
    const piTotal = settle({ ...s, gukjinPi: true }, p).total;
    const meongTotal = settle({ ...s, gukjinPi: false }, p).total;
    if (piTotal !== meongTotal) return piTotal > meongTotal;
    if (yeolOther >= 5) return false;
    return singlePi >= 1 || turnsLeft <= 1;
  }

  if (lv <= 0) return rand() < 0.5;
  if (yeolOther >= 5) return false; // 멍박(7열끗) 노리기 및 피 강탈 방지
  if (yeolOther === 4 && plainPi < 7) return false;
  if (plainPi >= 6 && singlePi >= 1 && yeolOther <= 3) return true;
  if (turnsLeft <= 2) {
    const asPi = scoreCaptures(caps, true).base;
    const asMeong = scoreCaptures(caps, false).base;
    if (asPi !== asMeong) return asPi > asMeong;
    return plainPi >= 5 && (singlePi >= 1 || turnsLeft <= 1);
  }
  return null;
}

/** A suggested move for the player (the 고급 card sense — instant, no search). */
export function aiHint(s: GsState): HandAction | null {
  if (s.phase !== 'play' || handActions(s).length === 0) return null;
  return senseAction(s);
}

/** Play out a whole game between two AIs (tests / balancing). */
export function playOut(
  start: GsState,
  levels: [number, number],
  rand: () => number,
  maxSteps = 500,
): GsState {
  let s = start;
  for (let i = 0; i < maxSteps && s.phase !== 'over'; i++) {
    const lv = levels[s.turn];
    if (s.phase === 'play') s = playHand(s, aiChooseAction(s, lv, rand));
    else if (s.phase === 'flip') s = flipCard(s);
    else if (s.phase === 'chooseFlip') s = chooseFlip(s, aiChooseFlip(s, lv, rand));
    else if (s.phase === 'collect') s = collect(s);
    else if (s.phase === 'goStop') s = aiGoStop(s, lv, rand) === 'go' ? declareGo(s) : declareStop(s);
  }
  return s;
}
