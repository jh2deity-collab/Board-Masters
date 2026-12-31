/*
 * Fast mutable mirror of the 맞고 engine, for the AI's Monte-Carlo rollouts.
 *
 * The real engine (engine.ts) is immutable and clones the whole state on every step, which is
 * right for the UI but ~50× too slow for thousands of playouts per decision. This module keeps
 * the same rules (뻑 · 쪽 · 따닥 · 쓸 · 폭탄 · 흔들기 · 피 steals · 첫뻑/연뻑/3뻑 · 고/스톱 ·
 * 피박/광박/멍박/고박 · 배판) on small mutable arrays and per-player counters. A differential
 * test (tests/gostop.test.ts) plays random games through both and checks they agree.
 *
 * It also hosts the "card sense" policy, since that runs inside every rollout.
 */
import {
  CARDS,
  CHAIN_PPEOK_BONUS,
  FIRST_PPEOK_BONUS,
  interchangeable,
  type GsState,
  type HandAction,
  type Player,
  TRIPLE_PPEOK_POINTS,
  WIN_THRESHOLD,
} from './engine.ts';

/* ------------------------------------------------------------------ */
/* Static card tables                                                  */
/* ------------------------------------------------------------------ */

const MONTH = new Int8Array(48);
/** 0 광, 1 열끗, 2 띠, 3 피 */
const KIND = new Int8Array(48);
const PIV = new Int8Array(48);
/** 0 고도리, 1 홍단, 2 청단, 3 초단, -1 none */
const SET = new Int8Array(48).fill(-1);
const BI = new Int8Array(48);
const GUK = new Int8Array(48);
for (const c of CARDS) {
  MONTH[c.id] = c.month;
  KIND[c.id] = c.kind === 'gwang' ? 0 : c.kind === 'yeol' ? 1 : c.kind === 'tti' ? 2 : 3;
  PIV[c.id] = c.piValue;
  BI[c.id] = c.bi ? 1 : 0;
  GUK[c.id] = c.gukjin ? 1 : 0;
}
[
  [4, 12, 29],
  [1, 5, 9],
  [21, 33, 37],
  [13, 17, 25],
].forEach((ids, k) => ids.forEach((id) => (SET[id] = k)));

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

/** Per-player capture counters (enough to score, settle and steal 피). */
export interface Stats {
  gwang: number;
  bi: number;
  /** 열끗 excluding 국진 */
  yeol: number;
  guk: number;
  tti: number;
  set: number[];
  /** single 피 cards */
  p1: number;
  /** 쌍피 cards */
  p2: number;
}

export interface Fs {
  turn: Player;
  phase: 'play' | 'go' | 'over';
  hands: [number[], number[]];
  /** Floor cards per month (index 1–12). */
  floor: number[][];
  floorTotal: number;
  pile: number[];
  pileAt: number;
  st: [Stats, Stats];
  /** Captured cards per month (either side). */
  capM: number[];
  /** Hand cards per month, per player. */
  handM: [number[], number[]];
  ppOwner: number[];
  ppCount: [number, number];
  goCount: [number, number];
  goScore: [number, number];
  shakes: [number, number];
  dummies: [number, number];
  turnsPlayed: [number, number];
  ppStreak: [number, number];
  bonus: [number, number];
  /** 피 each player must win back (and one more) after losing 피 following 고; 0 = none. */
  piLock: [number, number];
  /** 9월 국진 choice: true = 피 (counts as 쌍피), false = 멍 (열끗), null = the better reading. */
  gukPi: boolean | null;
  stake: number;
  /** Set when over: winner (-1 = 나가리) and points. */
  winner: number;
  total: number;
}

const newStats = (): Stats => ({ gwang: 0, bi: 0, yeol: 0, guk: 0, tti: 0, set: [0, 0, 0, 0], p1: 0, p2: 0 });

function addCard(st: Stats, id: number, gukPi: boolean | null = null) {
  const k = KIND[id];
  if (k === 0) {
    st.gwang++;
    st.bi += BI[id];
  } else if (k === 1) {
    // 9월 국진: counted as 쌍피 when the holder chose 피, as 열끗 for 멍, or the better reading (null)
    if (GUK[id] && gukPi === true) st.p2++;
    else if (GUK[id] && gukPi === false) st.yeol++;
    else if (GUK[id]) st.guk++;
    else st.yeol++;
  } else if (k === 2) st.tti++;
  else if (PIV[id] === 2) st.p2++;
  else st.p1++;
  const s = SET[id];
  if (s >= 0) st.set[s]++;
}

/** Build a rollout state from an engine state in phase 'play', 'goStop' or 'over'. */
export function fromState(s: GsState): Fs {
  const floor: number[][] = [[], [], [], [], [], [], [], [], [], [], [], [], []];
  for (const id of s.floor) floor[MONTH[id]].push(id);
  const capM = new Array(13).fill(0);
  const st: [Stats, Stats] = [newStats(), newStats()];
  for (const p of [0, 1] as const)
    for (const id of s.caps[p]) {
      addCard(st[p], id, s.gukjinPi ?? null);
      capM[MONTH[id]]++;
    }
  const handM: [number[], number[]] = [new Array(13).fill(0), new Array(13).fill(0)];
  for (const p of [0, 1] as const) for (const id of s.hands[p]) handM[p][MONTH[id]]++;
  const r = s.result;
  return {
    turn: s.turn,
    phase: s.phase === 'over' ? 'over' : s.phase === 'goStop' ? 'go' : 'play',
    hands: [s.hands[0].slice(), s.hands[1].slice()],
    floor,
    floorTotal: s.floor.length,
    pile: s.pile.slice(),
    pileAt: 0,
    st,
    capM,
    handM,
    ppOwner: s.ppeokOwner.slice(),
    ppCount: [s.ppeokCount[0], s.ppeokCount[1]],
    goCount: [s.goCount[0], s.goCount[1]],
    goScore: [s.goScore[0], s.goScore[1]],
    shakes: [s.shakes[0], s.shakes[1]],
    dummies: [s.dummies[0], s.dummies[1]],
    turnsPlayed: [s.turnsPlayed[0], s.turnsPlayed[1]],
    ppStreak: [s.ppeokStreak[0], s.ppeokStreak[1]],
    bonus: [s.bonus[0], s.bonus[1]],
    piLock: [s.piLock?.[0] ?? 0, s.piLock?.[1] ?? 0],
    gukPi: s.gukjinPi ?? null,
    stake: s.stake,
    winner: r ? (r.kind === 'win' ? r.winner : -1) : -1,
    total: r && r.kind === 'win' ? r.settlement.total : 0,
  };
}

const cloneStats = (a: Stats): Stats => ({ ...a, set: a.set.slice() });

export function cloneFs(f: Fs): Fs {
  return {
    ...f,
    hands: [f.hands[0].slice(), f.hands[1].slice()],
    floor: f.floor.map((x) => x.slice()),
    pile: f.pile, // read-only during a rollout (pileAt advances)
    st: [cloneStats(f.st[0]), cloneStats(f.st[1])],
    capM: f.capM.slice(),
    handM: [f.handM[0].slice(), f.handM[1].slice()],
    ppOwner: f.ppOwner.slice(),
    ppCount: [f.ppCount[0], f.ppCount[1]],
    goCount: [f.goCount[0], f.goCount[1]],
    goScore: [f.goScore[0], f.goScore[1]],
    shakes: [f.shakes[0], f.shakes[1]],
    dummies: [f.dummies[0], f.dummies[1]],
    turnsPlayed: [f.turnsPlayed[0], f.turnsPlayed[1]],
    ppStreak: [f.ppStreak[0], f.ppStreak[1]],
    bonus: [f.bonus[0], f.bonus[1]],
    piLock: [f.piLock[0], f.piLock[1]],
    gukPi: f.gukPi,
  };
}

/* ------------------------------------------------------------------ */
/* Scoring (mirrors scoreCaptures / settle)                             */
/* ------------------------------------------------------------------ */

interface Sc {
  base: number;
  gwangPts: number;
  piPts: number;
  yeolCount: number;
}

function scoreAs(st: Stats, gukAsPi: boolean, out: Sc) {
  const g = st.gwang;
  const gp = g === 5 ? 15 : g === 4 ? 4 : g === 3 ? (st.bi ? 2 : 3) : 0;
  const yc = st.yeol + (st.guk && !gukAsPi ? 1 : 0);
  const y = yc >= 5 ? yc - 4 : 0;
  const t = st.tti >= 5 ? st.tti - 4 : 0;
  const pi = st.p1 + 2 * st.p2 + (st.guk && gukAsPi ? 2 : 0);
  const p = pi >= 10 ? pi - 9 : 0;
  const sets = (st.set[0] === 3 ? 5 : 0) + (st.set[1] === 3 ? 3 : 0) + (st.set[2] === 3 ? 3 : 0) + (st.set[3] === 3 ? 3 : 0);
  out.base = gp + y + t + p + sets;
  out.gwangPts = gp;
  out.piPts = p;
  out.yeolCount = yc;
}

const SC_A: Sc = { base: 0, gwangPts: 0, piPts: 0, yeolCount: 0 };
const SC_B: Sc = { base: 0, gwangPts: 0, piPts: 0, yeolCount: 0 };

/** Best score (국진 as 열끗 unless 쌍피 scores more or enables 피박 on a tie), written into SC_A. */
function score(st: Stats): Sc {
  scoreAs(st, true, SC_A);
  if (st.guk) {
    scoreAs(st, false, SC_B);
    if (SC_B.base > SC_A.base || (SC_B.base === SC_A.base && SC_A.piPts === 0)) {
      SC_A.base = SC_B.base;
      SC_A.gwangPts = SC_B.gwangPts;
      SC_A.piPts = SC_B.piPts;
      SC_A.yeolCount = SC_B.yeolCount;
    }
  }
  return SC_A;
}

export function baseScore(st: Stats): number {
  return score(st).base;
}

function settleFs(f: Fs, w: Player) {
  const l = (1 - w) as Player;
  const sc = score(f.st[w]);
  const base = sc.base;
  const wPi = sc.piPts;
  const wG = sc.gwangPts;
  const wY = sc.yeolCount;
  const ls = f.st[l];
  const loserPi = ls.p1 + 2 * ls.p2 + 2 * ls.guk;
  const goCount = f.goCount[w];
  const goMult = goCount >= 3 ? 2 ** (goCount - 2) : 1;
  let core = (base + goCount) * goMult * 2 ** f.shakes[w];
  if (wPi > 0 && loserPi <= 6) core *= 2; // 피박: fewer than 7 피
  if (wG > 0 && ls.gwang === 0) core *= 2;
  if (wY >= 7) core *= 2;
  if (f.goCount[l] > 0) core *= 2;
  f.phase = 'over';
  f.winner = w;
  f.total = (core + f.bonus[w]) * f.stake;
}

/* ------------------------------------------------------------------ */
/* Turn                                                                */
/* ------------------------------------------------------------------ */

/** 0 play a card, 1 폭탄, 2 패 넘기기 */
export interface FsAction {
  kind: 0 | 1 | 2;
  card: number;
  month: number;
  target: number;
  shake: boolean;
}

const CAPS: number[] = [];

function takeAll(f: Fs, m: number) {
  const fl = f.floor[m];
  for (const id of fl) CAPS.push(id);
  f.floorTotal -= fl.length;
  f.floor[m] = [];
}

function takeOne(f: Fs, m: number, id: number) {
  const fl = f.floor[m];
  const i = fl.indexOf(id);
  fl.splice(i, 1);
  f.floorTotal--;
  CAPS.push(id);
}

/** 뻑 stack taken: returns 피 to steal. */
function stack(f: Fs, m: number, p: Player): number {
  const owner = f.ppOwner[m];
  if (owner === -1) return 0;
  f.ppOwner[m] = -1;
  return owner === p ? 2 : 1;
}

function removeFromHand(f: Fs, p: Player, id: number) {
  const h = f.hands[p];
  const i = h.indexOf(id);
  h.splice(i, 1);
  f.handM[p][MONTH[id]]--;
}

/**
 * One whole turn (lay, flip, collect, 고/스톱 check). `pickFlip` chooses between two floor
 * cards when the flip matches both.
 */
export function fsTurn(f: Fs, a: FsAction, pickFlip: (f: Fs, flip: number, choices: number[]) => number): void {
  const p = f.turn;
  const o = (1 - p) as Player;
  CAPS.length = 0;
  let steals = 0;
  let ppeokNow = false;
  let H = -1;
  let m = 0;
  let k = 0;
  let bomb = false;
  if (a.kind === 2) f.dummies[p]--;
  else if (a.kind === 1) {
    m = a.month;
    const h = f.hands[p];
    for (let i = h.length - 1; i >= 0; i--)
      if (MONTH[h[i]] === m) {
        f.floor[m].push(h[i]);
        f.floorTotal++;
        h.splice(i, 1);
      }
    f.handM[p][m] = 0;
    f.shakes[p]++;
    f.dummies[p] += 2;
    bomb = true;
  } else {
    H = a.card;
    m = MONTH[H];
    k = f.floor[m].length;
    if (a.shake) f.shakes[p]++;
    removeFromHand(f, p, H);
    f.floor[m].push(H);
    f.floorTotal++;
  }
  const F = f.pile[f.pileAt++];
  const fm = MONTH[F];
  f.floor[fm].push(F);
  f.floorTotal++;

  let resolveFlip = true;
  if (bomb) {
    takeAll(f, m);
    steals += 1 + stack(f, m, p);
    if (fm === m) resolveFlip = false;
  } else if (H >= 0 && fm === m) {
    resolveFlip = false;
    if (k === 0) {
      takeAll(f, m);
      steals += 1; // 쪽
    } else if (k === 1) {
      if (f.pileAt >= f.pile.length) {
        // 마지막 순서: 뻑이 성립하지 않으며, 원래 바닥 패와 낸 패 2장을 가져간다 (뒤집은 패 F는 바닥에 남음)
        const orig = f.floor[m][0];
        takeOne(f, m, orig);
        takeOne(f, m, H);
      } else {
        f.ppOwner[m] = p;
        f.ppCount[p]++;
        ppeokNow = true;
      }
    } else {
      takeAll(f, m);
      steals += 1; // 따닥
    }
  } else if (H >= 0) {
    if (k === 1) takeAll(f, m);
    else if (k === 2) {
      takeOne(f, m, H);
      takeOne(f, m, a.target);
    } else if (k === 3) {
      takeAll(f, m);
      steals += stack(f, m, p);
    }
  }
  if (resolveFlip) {
    const fl = f.floor[fm];
    const others = fl.length - 1;
    if (others === 1) takeAll(f, fm);
    else if (others === 2) {
      const choices = fl.filter((id) => id !== F);
      // same-value 피: either one scores the same, the engine takes the first without asking
      const t = interchangeable(choices[0], choices[1]) ? choices[0] : pickFlip(f, F, choices);
      takeOne(f, fm, F);
      takeOne(f, fm, t);
    } else if (others === 3) {
      takeAll(f, fm);
      steals += stack(f, fm, p);
    }
  }

  // collect
  const me = f.st[p];
  for (const id of CAPS) {
    addCard(me, id, f.gukPi);
    f.capM[MONTH[id]]++;
  }
  for (let mm = 1; mm <= 12; mm++) if (f.ppOwner[mm] !== -1 && f.floor[mm].length === 0) f.ppOwner[mm] = -1;
  const pileLeft = f.pile.length - f.pileAt;
  if (f.floorTotal === 0 && CAPS.length > 0 && pileLeft > 0) steals++;
  const op = f.st[o];
  let rem = steals;
  if (rem > 0 && (op.p1 > 0 || op.p2 > 0)) {
    // mirror of the engine: a 고 caller who loses 피 must win them back plus one
    if (f.goCount[o] > 0) {
      const before = op.p1 + 2 * op.p2;
      f.piLock[o] = Math.max(f.piLock[o], before + 1);
    }
    // 2+ 피 owed (e.g. 자뻑 2피): one 쌍피 (비, 똥, or 피-chosen 구 멍) counts as 2피
    while (rem >= 2) {
      if (op.p2 > 0) {
        op.p2--;
        me.p2++;
        rem -= 2;
      } else if (op.p1 > 0) {
        op.p1--;
        me.p1++;
        rem -= 1;
      } else break;
    }
    if (rem === 1) {
      if (op.p1 > 0) {
        op.p1--;
        me.p1++;
      } else if (op.p2 > 0) {
        op.p2--;
        me.p2++;
      }
    }
  }
  if (ppeokNow) {
    if (f.turnsPlayed[p] === 0) f.bonus[p] += FIRST_PPEOK_BONUS;
    f.ppStreak[p]++;
    if (f.ppStreak[p] === 2 && f.ppCount[p] < 3) f.bonus[p] += CHAIN_PPEOK_BONUS;
  } else f.ppStreak[p] = 0;
  f.turnsPlayed[p]++;

  if (f.ppCount[p] >= 3) {
    f.phase = 'over';
    f.winner = p;
    f.total = (TRIPLE_PPEOK_POINTS + f.bonus[p]) * f.stake;
    return;
  }
  // a 피 requirement is cleared once the 피 are won back
  for (const x of [0, 1] as Player[]) {
    if (f.piLock[x] > 0 && f.st[x].p1 + 2 * f.st[x].p2 >= f.piLock[x]) f.piLock[x] = 0;
  }
  const base = score(me).base;
  const winOk = f.piLock[p] === 0 || me.p1 + 2 * me.p2 >= f.piLock[p];
  // Mirror of the engine: last card at 7+ ends the round; otherwise play goes on while cards remain.
  const moverOut = f.hands[p].length === 0 && f.dummies[p] === 0;
  if (moverOut && base >= WIN_THRESHOLD && winOk) {
    settleFs(f, p);
    return;
  }
  // 7+ points with cards left in the deck: 고/스톱 decision. An empty deck without a stop is 나가리.
  if (base >= WIN_THRESHOLD && base > f.goScore[p] && winOk && pileLeft > 0) {
    f.phase = 'go';
    return;
  }
  if (pileLeft === 0) {
    f.phase = 'over';
    f.winner = -1;
    f.total = 0;
    return;
  }
  const oOut = f.hands[o].length === 0 && f.dummies[o] === 0;
  if (moverOut && oOut) {
    f.phase = 'over';
    f.winner = -1;
    f.total = 0;
    return;
  }
  f.turn = oOut ? p : o;
  f.phase = 'play';
}

export function fsGo(f: Fs) {
  const p = f.turn;
  f.goCount[p]++;
  f.goScore[p] = score(f.st[p]).base;
  f.turn = (1 - p) as Player;
  f.phase = 'play';
}

export function fsStop(f: Fs) {
  settleFs(f, f.turn);
}

/** Points from p's seat once over. */
export function fsNet(f: Fs, p: Player): number {
  if (f.winner === -1) return 0;
  return f.winner === p ? f.total : -f.total;
}

/* ------------------------------------------------------------------ */
/* Card sense policy                                                    */
/* ------------------------------------------------------------------ */

/** Tunable weights of the card-sense evaluation. */
export interface Sense {
  deny: number;
  gwang: number[];
  bird: number[];
  dan: number[];
  piBase: number;
  piNear: number;
  piBak: number;
  steal: number;
  shake: number;
  bomb: number;
  dumpRisk: number;
  ppeokRisk: number;
  setup: number;
  /** Discount on a capture nobody else can ever make (the month's other cards are all accounted for). */
  safeDelay: number;
  /** 고 rule: fewest own turns left to 고, the opponent score allowed, max 고 count. */
  goTurns: number;
  goOpp: number;
  goOppLong: number;
  goMax: number;
}

export const SENSE: Sense = {
  deny: 0.65,
  gwang: [0.8, 1.3, 2.7],
  bird: [0.5, 1.1, 4.0],
  dan: [0.35, 0.8, 2.6],
  piBase: 0.26,
  piNear: 0.45,
  piBak: 0.22,
  steal: 0.75,
  shake: 1.2,
  bomb: 1.6,
  dumpRisk: 0.85,
  ppeokRisk: 0.9,
  setup: 0.25,
  safeDelay: 0.4,
  goTurns: 3,
  goOpp: 2,
  goOppLong: 3,
  goMax: 2,
};

function piUnit(X: Stats, k: Sense): number {
  const p = X.p1 + 2 * X.p2 + (X.guk && X.yeol < 4 ? 2 : 0);
  return k.piBase + (p >= 9 ? 0.75 : p >= 7 ? k.piNear : 0.1) + (p <= 5 ? k.piBak : 0);
}

/** Value (≈ points) for side X of adding card `id`. */
function gainFor(X: Stats, other: Stats, id: number, k: Sense): number {
  const kind = KIND[id];
  if (kind === 0) {
    const g = X.gwang;
    if (g >= 4) return 4;
    if (g === 3) return 1.4;
    if (g === 2 && (BI[id] || X.bi)) return k.gwang[2] * 0.75;
    return k.gwang[g] + (g === 0 && other.gwang >= 2 ? 0.6 : 0); // 광박 guard
  }
  const set = SET[id];
  const setLive = set >= 0 && other.set[set] === 0;
  if (kind === 1) {
    const y = X.yeol + (X.guk && X.yeol >= 4 ? 1 : 0);
    let v = 0.3 + (y === 4 ? 0.85 : y >= 5 ? 1 : y === 3 ? 0.25 : 0);
    if (setLive) v += k.bird[X.set[set]];
    if (GUK[id]) v = Math.max(v, 2 * piUnit(X, k));
    return v;
  }
  if (kind === 2) {
    const t = X.tti;
    let v = 0.25 + (t === 4 ? 0.85 : t >= 5 ? 1 : t === 3 ? 0.2 : 0);
    if (setLive) v += k.dan[X.set[set]];
    return v;
  }
  return PIV[id] * piUnit(X, k);
}

const W = new Float64Array(48);
const WO = new Float64Array(48);
const UNSEEN = new Int8Array(13);

/** Fill W (worth to the mover incl. denial), WO (worth to the opponent) and UNSEEN. */
function prepare(f: Fs, k: Sense): number {
  const p = f.turn;
  const me = f.st[p];
  const op = f.st[1 - p];
  for (let id = 0; id < 48; id++) {
    const a = gainFor(me, op, id, k);
    const b = gainFor(op, me, id, k);
    W[id] = a + k.deny * b;
    WO[id] = b + k.deny * a;
  }
  let total = 0;
  const hm = f.handM[p];
  for (let m = 1; m <= 12; m++) {
    const u = 4 - hm[m] - f.floor[m].length - f.capM[m];
    UNSEEN[m] = u;
    total += u;
  }
  return total;
}

function scoreAction(f: Fs, a: FsAction, k: Sense, unseenTotal: number): number {
  const p = f.turn;
  if (a.kind === 2) return -0.05;
  const flipP = (m: number) => (unseenTotal > 0 ? UNSEEN[m] / unseenTotal : 0);
  if (a.kind === 1) {
    let val = k.bomb + k.steal + 0.3;
    for (const id of f.hands[p]) if (MONTH[id] === a.month) val += W[id];
    for (const id of f.floor[a.month]) val += W[id];
    return val;
  }
  const c = a.card;
  const m = MONTH[c];
  const fl = f.floor[m];
  const n = fl.length;
  let val: number;
  if (n === 0) {
    const u = UNSEEN[m];
    const oppHand = f.hands[1 - p].length;
    const take = u === 0 ? 0 : Math.min(1, (u * (oppHand + 1)) / Math.max(1, unseenTotal));
    val = -k.dumpRisk * take * WO[c] - 0.12 * W[c];
    if (f.handM[p][m] >= 2) val += k.setup * (1 - take);
    val += flipP(m) * (W[c] + k.steal * 0.8); // 쪽
    if (a.shake) val += k.shake;
  } else if (n === 1) {
    val = W[c] + W[fl[0]];
    // nobody else holds or can flip this month: the capture can wait for a quieter turn
    if (UNSEEN[m] === 0) val *= 1 - k.safeDelay;
    else if (f.pile.length - f.pileAt > 1) val -= flipP(m) * k.ppeokRisk * (val + 0.6); // 뻑 (마지막 차례엔 뻑 없음)
  } else if (n === 2) {
    const t = a.target;
    val = W[c] + W[t];
    val += flipP(m) * (W[fl[0] === t ? fl[1] : fl[0]] + k.steal); // 따닥
  } else {
    val = W[c] + W[fl[0]] + W[fl[1]] + W[fl[2]] + k.steal * (f.ppOwner[m] === p ? 2 : f.ppOwner[m] === -1 ? 0 : 1);
  }
  return val;
}

const ACT: FsAction = { kind: 0, card: -1, month: 0, target: -1, shake: false };
const BEST: FsAction = { kind: 0, card: -1, month: 0, target: -1, shake: false };

/** The card-sense choice for the mover. The returned object is reused — copy it if kept. */
export function senseChoose(f: Fs, k: Sense = SENSE): FsAction {
  const p = f.turn;
  const unseenTotal = prepare(f, k);
  let bestV = -Infinity;
  const consider = (kind: 0 | 1 | 2, card: number, month: number, target: number, shake: boolean) => {
    ACT.kind = kind;
    ACT.card = card;
    ACT.month = month;
    ACT.target = target;
    ACT.shake = shake;
    const v = scoreAction(f, ACT, k, unseenTotal);
    if (v > bestV) {
      bestV = v;
      BEST.kind = kind;
      BEST.card = card;
      BEST.month = month;
      BEST.target = target;
      BEST.shake = shake;
    }
  };
  const hm = f.handM[p];
  for (const c of f.hands[p]) {
    const m = MONTH[c];
    const fl = f.floor[m];
    if (fl.length === 2) {
      consider(0, c, m, fl[0], false);
      if (!interchangeable(fl[0], fl[1])) consider(0, c, m, fl[1], false);
    } else consider(0, c, m, -1, fl.length === 0 && hm[m] === 3);
    if (hm[m] === 3 && fl.length === 1) consider(1, c, m, -1, false);
  }
  if (f.dummies[p] > 0) consider(2, -1, 0, -1, false);
  return BEST;
}

/** Every distinct move (shaking whenever allowed) with its card-sense score, best first. */
export function senseRanked(f: Fs, k: Sense = SENSE): { a: FsAction; v: number }[] {
  const p = f.turn;
  const unseenTotal = prepare(f, k);
  const out: { a: FsAction; v: number }[] = [];
  const add = (a: FsAction) => out.push({ a, v: scoreAction(f, a, k, unseenTotal) });
  const hm = f.handM[p];
  const bombed: number[] = [];
  for (const c of f.hands[p]) {
    const m = MONTH[c];
    const fl = f.floor[m];
    if (fl.length === 2) {
      add({ kind: 0, card: c, month: m, target: fl[0], shake: false });
      if (!interchangeable(fl[0], fl[1])) add({ kind: 0, card: c, month: m, target: fl[1], shake: false });
    } else add({ kind: 0, card: c, month: m, target: -1, shake: fl.length === 0 && hm[m] === 3 });
    if (hm[m] === 3 && fl.length === 1 && !bombed.includes(m)) {
      bombed.push(m);
      add({ kind: 1, card: -1, month: m, target: -1, shake: false });
    }
  }
  if (f.dummies[p] > 0) add({ kind: 2, card: -1, month: 0, target: -1, shake: false });
  return out.sort((x, y) => y.v - x.v);
}

/** Re-deal the cards the mover cannot see (opponent hand + rest of the pile). */
export function redeal(base: Fs, rand: () => number): Fs {
  const o = (1 - base.turn) as Player;
  const pool = base.hands[o].concat(base.pile.slice(base.pileAt));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = pool[i];
    pool[i] = pool[j];
    pool[j] = t;
  }
  const h = base.hands[o].length;
  const f = cloneFs(base);
  f.hands[o] = pool.slice(0, h);
  const hm = new Array(13).fill(0);
  for (const id of f.hands[o]) hm[MONTH[id]]++;
  f.handM[o] = hm;
  f.pile = pool.slice(h);
  f.pileAt = 0;
  return f;
}

/** Which of two floor cards the flip should take. */
export function senseFlip(f: Fs, _flip: number, choices: number[], k: Sense = SENSE): number {
  const p = f.turn;
  const me = f.st[p];
  const op = f.st[1 - p];
  let best = choices[0];
  let bestV = -Infinity;
  for (const id of choices) {
    const v = gainFor(me, op, id, k) + k.deny * gainFor(op, me, id, k);
    if (v > bestV) {
      bestV = v;
      best = id;
    }
  }
  return best;
}

/** Quick 고/스톱 rule used inside rollouts. */
export function senseGo(f: Fs, k: Sense = SENSE): boolean {
  const p = f.turn;
  const turnsLeft = f.hands[p].length + f.dummies[p];
  if (turnsLeft <= 1 || f.pileAt >= f.pile.length) return false;
  if (f.goCount[p] >= k.goMax) return false;
  const opp = score(f.st[1 - p]).base;
  return turnsLeft >= k.goTurns && opp <= (turnsLeft >= 5 ? k.goOppLong : k.goOpp);
}

/** Finish the game with the card-sense policy for both sides. */
export function playoutFs(f: Fs, k: Sense = SENSE): void {
  for (let i = 0; i < 64 && f.phase !== 'over'; i++) {
    if (f.phase === 'go') {
      if (senseGo(f, k)) fsGo(f);
      else fsStop(f);
    } else fsTurn(f, senseChoose(f, k), (ff, F, ch) => senseFlip(ff, F, ch, k));
  }
}

/** Convert a rollout action to the engine's HandAction. */
export function toHandAction(a: FsAction): HandAction {
  if (a.kind === 2) return { type: 'dummy' };
  if (a.kind === 1) return { type: 'bomb', month: a.month };
  const out: HandAction = { type: 'play', card: a.card };
  if (a.target >= 0) out.target = a.target;
  if (a.shake) out.shake = true;
  return out;
}

/** Convert an engine HandAction to a rollout action. */
export function fromHandAction(a: HandAction): FsAction {
  if (a.type === 'dummy') return { kind: 2, card: -1, month: 0, target: -1, shake: false };
  if (a.type === 'bomb') return { kind: 1, card: -1, month: a.month, target: -1, shake: false };
  return { kind: 0, card: a.card, month: MONTH[a.card], target: a.target ?? -1, shake: !!a.shake };
}
