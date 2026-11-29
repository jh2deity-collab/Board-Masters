/*
 * Expected-value hold'em engine used by the two strongest AI levels.
 *
 * Every decision:
 *   1. Models the opponent's range over all 1,326 hole-card combos. Preflop the range is narrowed by
 *      position and action (open, limp, call, re-raise, shove) using the opponent's observed frequencies;
 *      postflop every bet, raise, call and check re-weights the combos by how strong they are on that
 *      board (value vs bluff weights scale with how aggressive the opponent has been).
 *   2. Runs a Monte-Carlo simulation against that weighted range (exact enumeration on the river) and
 *      remembers, per sample, how strong the opponent's hand looks — so the equity against just the part
 *      of the range that would continue against a bet is available without another simulation.
 *   3. Scores fold / check / call / several bet and raise sizes by expected chips, using pot odds, a
 *      position-dependent equity-realisation factor, implied odds for draws, a fold model (minimum-defence
 *      frequency adjusted by the opponent's real fold rate and the board texture) and the risk of being
 *      raised off a bluff. Short stacks switch to push/fold against Nash-like calling ranges.
 *   4. Picks among near-equal options at random (softmax over EV) so value bets, bluffs and checks mix.
 * Exploit bots fall out of the model: a calling station's fold rate goes to zero (no bluffs, thin value),
 * a maniac's bet range stays wide (call down and trap), a rock's folds are attacked.
 */
import { rankOf, suitOf, type Card } from './cards.ts';
import { score, straightHigh } from './evaluator.ts';
import { other, potSize, legalActions, clampRaise, type HandState, type PlayerAction, type Profile, type Seat } from './engine.ts';
import { preflopPercentile } from './preflop.ts';

export interface ExpertConfig {
  /** Monte-Carlo samples before the river (the river is enumerated exactly). */
  iters: number;
  /** Read the opponent's tendencies from the match profile. */
  adapt: boolean;
  /** Softmax temperature as a fraction of the pot (higher = more random). */
  temp: number;
  /** Standard deviation of noise added to the equity estimate. */
  eqNoise: number;
  /** Occasionally limp premium hands from the button / check strong hands to trap. */
  traps: boolean;
}

/* ------------------------------------------------------------------ */
/* Combos                                                              */
/* ------------------------------------------------------------------ */

const NC = 1326;
const CA = new Uint8Array(NC);
const CB = new Uint8Array(NC);
/** Preflop percentile of each combo (0 = best). */
const PCT = new Float64Array(NC);
{
  let k = 0;
  for (let a = 0; a < 52; a++)
    for (let b = a + 1; b < 52; b++) {
      CA[k] = a;
      CB[k] = b;
      PCT[k] = preflopPercentile(a, b);
      k++;
    }
}

/* ------------------------------------------------------------------ */
/* Opponent read                                                       */
/* ------------------------------------------------------------------ */

interface Read {
  /** Unopened button: raise / raise-or-limp frequency. */
  sbRaise: number;
  sbVpip: number;
  /** Preflop: folds / re-raises when facing a raise. */
  preFold: number;
  preReraise: number;
  /** Fraction of hands with a preflop shove. */
  preAllIn: number;
  /** Overall preflop raise frequency. */
  pfr: number;
  /** Postflop: share of actions that are bets/raises; folds when facing a bet. */
  postAggr: number;
  postFold: number;
  /** Average size (call ÷ pot) of the bets those fold rates were measured against. */
  preSize: number;
  postSize: number;
}

const PRIOR: Read = { sbRaise: 0.55, sbVpip: 0.85, preFold: 0.4, preReraise: 0.12, preAllIn: 0.03, pfr: 0.4, postAggr: 0.3, postFold: 0.4, preSize: 0.45, postSize: 0.38 };

/** Smoothed frequency: k pseudo-observations at the prior. */
const est = (num: number, den: number, prior: number, k = 6) => (num + prior * k) / (den + k);

function readOf(p: Profile | undefined, adapt: boolean): Read {
  if (!adapt || !p || !p.hands) return PRIOR;
  const z = (x: number | undefined) => x ?? 0;
  return {
    sbRaise: est(z(p.sbRaise), z(p.sbHands), PRIOR.sbRaise),
    sbVpip: est(z(p.sbRaise) + z(p.sbLimp), z(p.sbHands), PRIOR.sbVpip),
    preFold: est(z(p.preFolds), z(p.preFaced), PRIOR.preFold),
    preReraise: est(z(p.preReraise), z(p.preFaced), PRIOR.preReraise),
    preAllIn: est(z(p.preAllIn), p.hands, PRIOR.preAllIn),
    pfr: est(z(p.pfr), p.hands, PRIOR.pfr),
    postAggr: est(z(p.postAggr), z(p.postAggr) + z(p.postCalls) + z(p.postChecks), PRIOR.postAggr),
    postFold: est(z(p.postFolds), z(p.postFaced), PRIOR.postFold),
    preSize: est(z(p.preSize) / 1000, z(p.preFaced), PRIOR.preSize),
    postSize: est(z(p.postSize) / 1000, z(p.postFaced), PRIOR.postSize),
  };
}

/* ------------------------------------------------------------------ */
/* Push / fold                                                         */
/* ------------------------------------------------------------------ */

// Approximate heads-up Nash push (button) and call (big blind) widths by effective stack in big blinds.
const NASH_BB = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 25, 30, 40];
const NASH_PUSH = [1, 1, 0.92, 0.86, 0.8, 0.75, 0.7, 0.66, 0.62, 0.58, 0.52, 0.47, 0.42, 0.38, 0.35, 0.28, 0.22, 0.15];
const NASH_CALL = [1, 0.85, 0.72, 0.64, 0.57, 0.52, 0.48, 0.45, 0.42, 0.4, 0.35, 0.32, 0.29, 0.26, 0.24, 0.2, 0.17, 0.13];

function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++)
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  return ys[ys.length - 1];
}
const nashPush = (bbs: number) => interp(NASH_BB, NASH_PUSH, bbs);
const nashCall = (bbs: number) => interp(NASH_BB, NASH_CALL, bbs);

/* ------------------------------------------------------------------ */
/* Board strength                                                      */
/* ------------------------------------------------------------------ */

const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
/** Smooth "is in the top `width` of all hands" for preflop percentiles. */
const top = (pct: number, width: number) => 0.015 + 0.985 / (1 + Math.exp((pct - width) / 0.035));
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const DRAW_NONE = 0;
const DRAW_GUT = 1;
const DRAW_STRONG = 2; // flush draw or open-ended
const DRAW_COMBO = 3;

interface BoardInfo {
  cards: Card[];
  suitCnt: number[];
  mask: number;
  outs: number;
  wet: boolean;
}

function boardInfo(board: readonly Card[]): BoardInfo {
  const suitCnt = [0, 0, 0, 0];
  let mask = 0;
  for (const c of board) {
    suitCnt[suitOf(c)]++;
    mask |= 1 << rankOf(c);
  }
  let outs = 0;
  if (board.length >= 3 && board.length < 5 && !straightHigh(mask))
    for (let r = 2; r <= 14; r++) if (!(mask & (1 << r)) && straightHigh(mask | (1 << r))) outs++;
  const rs = board.map(rankOf).sort((a, b) => a - b);
  let connected = false;
  for (let i = 1; i < rs.length; i++) if (rs[i] !== rs[i - 1] && rs[i] - rs[i - 1] <= 2) connected = true;
  const wet = Math.max(...suitCnt) >= 2 || connected;
  return { cards: board.slice(), suitCnt, mask, outs, wet };
}

/** Draw class of a hand on a flop or turn (0 on the river). */
function drawClass(a: Card, b: Card, bi: BoardInfo): number {
  const n = bi.cards.length;
  if (n < 3 || n >= 5) return DRAW_NONE;
  const sa = suitOf(a);
  const sb = suitOf(b);
  const fa = bi.suitCnt[sa] + 1 + (sb === sa ? 1 : 0);
  const fb = sb === sa ? fa : bi.suitCnt[sb] + 1;
  const flush = fa === 4 || fb === 4;
  const mask = bi.mask | (1 << rankOf(a)) | (1 << rankOf(b));
  let st = 0;
  if (!straightHigh(mask)) {
    let outs = 0;
    for (let r = 2; r <= 14; r++) if (!(mask & (1 << r)) && straightHigh(mask | (1 << r))) outs++;
    if (outs > bi.outs) st = outs >= 2 ? 2 : 1;
  }
  if (flush && st === 2) return DRAW_COMBO;
  if (flush || st === 2) return flush && st === 1 ? DRAW_COMBO : DRAW_STRONG;
  return st === 1 ? DRAW_GUT : DRAW_NONE;
}

const tmp7 = new Array<number>(7).fill(0);
function handScore(a: Card, b: Card, board: readonly Card[]): number {
  tmp7.length = 2 + board.length;
  tmp7[0] = a;
  tmp7[1] = b;
  for (let i = 0; i < board.length; i++) tmp7[2 + i] = board[i];
  return score(tmp7);
}

/**
 * Strength of every live combo as the weighted percentile within the range (0 = weakest, 1 = best).
 * Postflop by made hand with a floor for draws; preflop by the starting-hand chart.
 */
function strengths(w: Float64Array, board: readonly Card[], s: Float64Array, draw: Uint8Array) {
  const idx: number[] = [];
  const key = new Float64Array(NC);
  const bi = board.length ? boardInfo(board) : null;
  for (let i = 0; i < NC; i++) {
    if (w[i] <= 0) continue;
    idx.push(i);
    if (bi) {
      key[i] = handScore(CA[i], CB[i], board);
      draw[i] = drawClass(CA[i], CB[i], bi);
    } else {
      key[i] = -PCT[i];
      draw[i] = DRAW_NONE;
    }
  }
  idx.sort((x, y) => key[x] - key[y]);
  let total = 0;
  for (const i of idx) total += w[i];
  let acc = 0;
  let j = 0;
  while (j < idx.length) {
    let k = j;
    let grp = 0;
    while (k < idx.length && key[idx[k]] === key[idx[j]]) grp += w[idx[k++]];
    const v = total > 0 ? (acc + grp / 2) / total : 0.5;
    for (let t = j; t < k; t++) s[idx[t]] = v;
    acc += grp;
    j = k;
  }
  if (bi && board.length < 5) {
    let topBoard = 0;
    for (const c of board) topBoard = Math.max(topBoard, rankOf(c));
    for (const i of idx) {
      const d = draw[i];
      let floor = d === DRAW_COMBO ? 0.72 : d === DRAW_STRONG ? 0.58 : d === DRAW_GUT ? 0.34 : 0;
      if (board.length === 3 && rankOf(CA[i]) > topBoard && rankOf(CB[i]) > topBoard) floor = Math.max(floor, 0.3);
      if (s[i] < floor) s[i] = floor;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Range model                                                         */
/* ------------------------------------------------------------------ */

interface RangeOut {
  w: Float64Array;
  s: Float64Array;
  draw: Uint8Array;
  /** Weight left in the range as a fraction of all possible hands (1 = anything, 0.1 = very narrow). */
  mass: number;
}

function buildRange(h: HandState, me: Seat, read: Read): RangeOut {
  const op = other(me);
  const w = new Float64Array(NC);
  const known = new Set<number>([...h.seats[me].hole, ...h.board]);
  for (let i = 0; i < NC; i++) w[i] = known.has(CA[i]) || known.has(CB[i]) ? 0 : 1;
  const s = new Float64Array(NC);
  const draw = new Uint8Array(NC);

  const start: [number, number] = [h.seats[0].stack + h.seats[0].total, h.seats[1].stack + h.seats[1].total];
  const effBB = Math.min(start[0], start[1]) / h.bb;
  const loose = clamp(read.sbVpip / PRIOR.sbVpip, 0.5, 1.4);
  const contRatio = clamp((1 - read.preFold) / (1 - PRIOR.preFold), 0.2, 1.6);

  const bets: [number, number] = [0, 0];
  const tot: [number, number] = [0, 0];
  let street = 'preflop';
  let voluntary = false;
  let width = 1; // opponent's preflop range width (fraction of all hands)
  let strengthStreet = '';

  const mulPre = (f: (pct: number) => number) => {
    for (let i = 0; i < NC; i++) if (w[i] > 0) w[i] *= f(PCT[i]);
  };

  for (const a of h.actions) {
    if (a.street !== street) {
      street = a.street;
      bets[0] = bets[1] = 0;
      voluntary = false;
    }
    const potBefore = tot[0] + tot[1];
    if (a.kind === 'sb' || a.kind === 'bb') {
      bets[a.seat] = a.to;
      tot[a.seat] += a.amount;
      continue;
    }
    if (a.seat === op) {
      const aggressive = a.kind === 'bet' || a.kind === 'raise';
      if (street === 'preflop') {
        const shove = aggressive && (a.allIn || a.to >= 0.45 * start[op]);
        if (!voluntary) {
          if (op === h.button) {
            // Unopened button.
            if (aggressive) {
              width = shove
                ? clamp(Math.max(nashPush(effBB) * loose, read.preAllIn * 1.6, Math.min(read.sbRaise, 0.25)), 0.04, 1)
                : clamp(read.sbRaise, 0.05, 1);
              const wd = width;
              mulPre((p) => top(p, wd));
            } else if (a.kind === 'call') {
              const r = clamp(read.sbRaise, 0, 0.98);
              const v = clamp(read.sbVpip, r + 0.02, 1);
              mulPre((p) => (p <= r ? 0.25 : 1) * top(p, v));
              width = v;
            }
          } else {
            // Big blind after a limp.
            const raiseW = clamp(0.28 * (read.pfr / PRIOR.pfr), 0.05, 0.95);
            if (aggressive) {
              width = shove ? clamp(Math.max(nashPush(effBB) * loose, raiseW), 0.04, 1) : raiseW;
              const wd = width;
              mulPre((p) => top(p, wd));
            } else if (a.kind === 'check') {
              mulPre((p) => 1 - 0.65 * (top(p, raiseW) - 0.015));
            }
          }
        } else {
          // Facing a raise.
          const callAmt = a.kind === 'call' ? a.amount : 0;
          const reW = clamp(width * read.preReraise * 1.15, 0.02, width);
          if (a.kind === 'call') {
            let cont = clamp(width * (1 - read.preFold), 0.03, width);
            if (callAmt >= 0.35 * start[op] || a.allIn) cont = Math.min(cont, clamp(width * nashCall(effBB) * contRatio / 0.6, 0.03, width));
            const c = cont;
            const r = reW;
            mulPre((p) => top(p, c) * (1 - 0.6 * (top(p, r) - 0.015)));
            width = c;
          } else if (aggressive) {
            const bluff = clamp(read.preReraise * 0.5, 0.03, 0.9);
            const r = shove ? Math.max(reW, clamp(width * nashCall(effBB) * contRatio * 0.6, 0.03, width)) : reW;
            mulPre((p) => Math.max(top(p, r), p > r && p < 0.85 ? bluff : 0));
            width = r;
          }
        }
      } else {
        // Postflop: re-weight by strength on the board as it was then.
        if (strengthStreet !== street) {
          strengthStreet = street;
          const n = street === 'flop' ? 3 : street === 'turn' ? 4 : 5;
          strengths(w, h.board.slice(0, n), s, draw);
        }
        const frac = potBefore > 0 ? Math.max(0, a.to - bets[op]) / potBefore : 0.5;
        if (aggressive) {
          const isRaise = a.kind === 'raise';
          const valueT = clamp(0.5 + 0.12 * Math.min(frac, 2) + (isRaise ? 0.12 : 0), 0.45, 0.88);
          // A value-heavy player still bets ~30 % of the time; aggression beyond that is bluffs.
          const bluffW = clamp((read.postAggr - 0.3) * (isRaise ? 1.0 : 1.3), 0.04, 0.95);
          for (let i = 0; i < NC; i++) {
            if (w[i] <= 0) continue;
            let f = bluffW + (1 - bluffW) * sig((s[i] - valueT) / 0.08);
            if (draw[i] >= DRAW_STRONG) f = Math.max(f, 0.75);
            w[i] *= f;
          }
        } else if (a.kind === 'call') {
          const facedFrac = potBefore > 0 ? (bets[me] - bets[op]) / Math.max(1, potBefore - (bets[me] - bets[op])) : 0.5;
          const callT = clamp(read.postFold * (0.5 + 0.75 * Math.min(facedFrac, 1.5)), 0.02, 0.85);
          const slowW = 1 - 0.5 * read.postAggr;
          for (let i = 0; i < NC; i++) {
            if (w[i] <= 0) continue;
            let f = sig((s[i] - callT) / 0.08);
            if (draw[i] >= DRAW_STRONG) f = Math.max(f, 0.85);
            if (s[i] > 0.92) f *= slowW;
            w[i] *= f;
          }
        } else if (a.kind === 'check') {
          const trap = clamp(0.45 + 0.5 * (1 - read.postAggr), 0.3, 0.95);
          for (let i = 0; i < NC; i++) if (w[i] > 0 && s[i] > 0.82) w[i] *= trap;
        }
      }
    }
    if (a.kind === 'bet' || a.kind === 'raise') voluntary = true;
    bets[a.seat] = a.to;
    tot[a.seat] += a.amount;
  }
  // Final strengths on the current board.
  strengths(w, h.board, s, draw);
  let sum = 0;
  let live = 0;
  for (let i = 0; i < NC; i++) {
    if (known.has(CA[i]) || known.has(CB[i])) continue;
    live++;
    sum += w[i];
  }
  return { w, s, draw, mass: live ? sum / live : 1 };
}

/* ------------------------------------------------------------------ */
/* Equity against the range                                            */
/* ------------------------------------------------------------------ */
/** Outcomes bucketed by the opponent's strength, for equity against the top part of the range. */
const BUCKETS = 400;
interface EqTable {
  /** Weight and weight × outcome per strength bucket (0 = weakest). */
  w: Float64Array;
  o: Float64Array;
  total: number;
}

const deckBuf = new Array<number>(52);
const meBuf = new Array<number>(7);
const opBuf = new Array<number>(7);

function equityTable(hole: readonly Card[], board: readonly Card[], r: RangeOut, iters: number, rand: () => number, deadline: number): EqTable {
  const w = new Float64Array(BUCKETS);
  const o = new Float64Array(BUCKETS);
  const bucket = (s: number) => Math.min(BUCKETS - 1, Math.floor(s * BUCKETS));
  let total = 0;
  if (board.length === 5) {
    const mine = handScore(hole[0], hole[1], board);
    for (let i = 0; i < NC; i++) {
      const wi = r.w[i];
      if (wi <= 0) continue;
      const t = handScore(CA[i], CB[i], board);
      const b = bucket(r.s[i]);
      w[b] += wi;
      o[b] += wi * (mine > t ? 1 : mine === t ? 0.5 : 0);
      total += wi;
    }
    return { w, o, total };
  }
  const live = new Int32Array(NC);
  const cum = new Float64Array(NC);
  let nl = 0;
  let wsum = 0;
  for (let i = 0; i < NC; i++)
    if (r.w[i] > 0) {
      wsum += r.w[i];
      live[nl] = i;
      cum[nl++] = wsum;
    }
  if (!nl) return { w, o, total: 0 };
  let nd = 0;
  for (let c = 0; c < 52; c++) if (c !== hole[0] && c !== hole[1] && !board.includes(c)) deckBuf[nd++] = c;
  const need = 5 - board.length;
  const me = meBuf;
  const op = opBuf;
  me[0] = hole[0];
  me[1] = hole[1];
  for (let i = 0; i < board.length; i++) me[2 + i] = op[2 + i] = board[i];
  const off = 2 + board.length;
  for (let it = 0; it < iters; it++) {
    const u = rand() * wsum;
    let lo = 0;
    let hi = nl - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    const k = live[lo];
    const a = CA[k];
    const b = CB[k];
    op[0] = a;
    op[1] = b;
    for (let t = 0; t < need; t++) {
      let c: number;
      let p: number;
      do {
        p = t + Math.floor(rand() * (nd - t));
        c = deckBuf[p];
      } while (c === a || c === b);
      deckBuf[p] = deckBuf[t];
      deckBuf[t] = c;
      me[off + t] = op[off + t] = c;
    }
    const x = score(me);
    const y = score(op);
    const bk = bucket(r.s[k]);
    w[bk] += 1;
    o[bk] += x > y ? 1 : x === y ? 0.5 : 0;
    total += 1;
    if ((it & 63) === 63 && it >= 200 && now() > deadline) break;
  }
  return { w, o, total };
}

/** Equity against the strongest (1 − foldFrac) of the range by weight. */
function eqVsTop(t: EqTable, foldFrac: number): number {
  if (t.total <= 0) return 0.5;
  let want = t.total * (1 - foldFrac);
  let aw = 0;
  let ao = 0;
  for (let b = BUCKETS - 1; b >= 0 && want > 1e-9; b--) {
    if (t.w[b] <= 0) continue;
    const take = Math.min(1, want / t.w[b]);
    aw += t.w[b] * take;
    ao += t.o[b] * take;
    want -= t.w[b] * take;
  }
  if (aw <= 0) {
    // Nothing left that continues: equity against the strongest bucket.
    for (let b = BUCKETS - 1; b >= 0; b--) if (t.w[b] > 0) return t.o[b] / t.w[b];
    return 0.5;
  }
  return ao / aw;
}

/* ------------------------------------------------------------------ */
/* Decision                                                            */
/* ------------------------------------------------------------------ */

interface Option {
  action: PlayerAction;
  ev: number;
}

function gauss(rand: () => number) {
  return (rand() + rand() + rand() + rand() - 2) * 1.732;
}

export function decideExpert(h: HandState, cfg: ExpertConfig, rand: () => number, profile?: Profile, timeMs = 150): PlayerAction {
  const t0 = now();
  const legal = legalActions(h)!;
  const seat = h.toAct!;
  const op = other(seat);
  const me = h.seats[seat];
  const opp = h.seats[op];
  const read = readOf(profile, cfg.adapt);
  const P = potSize(h);
  const bb = h.bb;
  const toCall = legal.callAmount;
  const street = h.street;
  const preflop = street === 'preflop';
  const ip = seat === h.button; // in position postflop
  const startMe = me.stack + me.total;
  const startOp = opp.stack + opp.total;
  const effTotal = Math.min(startMe, startOp); // chips each side can lose this hand
  const effBB = effTotal / bb;
  const voluntaryPre = h.actions.some((a) => a.street === 'preflop' && (a.kind === 'raise' || a.kind === 'bet'));
  const pct = preflopPercentile(me.hole[0], me.hole[1]);
  const round5 = (x: number) => Math.round(x / 5) * 5;
  const raiseAct = (to: number): PlayerAction => {
    let t = clampRaise(h, round5(to));
    // Leaving a sliver behind makes no sense: commit fully.
    if (t - me.street >= 0.6 * me.stack || opp.stack + opp.street <= t) t = legal.maxTo;
    return { type: 'raise', to: t };
  };

  /* ---------- deep preflop charts (unopened pots) ---------- */
  if (preflop && !voluntaryPre && effBB > 14 && legal.canRaise) {
    if (seat === h.button && toCall > 0) {
      // Button opens most hands heads-up; tighter and bigger against players who never fold.
      const fold = read.preFold;
      const W = clamp(0.62 + 0.75 * (fold - 0.2), 0.55, 0.97);
      const size = fold < 0.22 ? 3 : fold > 0.5 ? 2 : 2.5;
      if (pct <= W) {
        if (cfg.traps && pct <= 0.05 && rand() < 0.1) return { type: 'call' };
        return raiseAct(bb * size);
      }
      const bbRaiseW = clamp(0.28 * (read.pfr / PRIOR.pfr), 0.05, 0.95);
      if (pct <= W + (bbRaiseW < 0.3 ? 0.14 : 0.06)) return { type: 'call' };
      return { type: 'fold' };
    }
    if (seat !== h.button && toCall === 0) {
      // Big blind after a limp: raise for value (and some bluffs against limp-folders).
      const vW = read.preFold < 0.22 ? 0.2 : 0.28;
      const bluffs = read.preFold > 0.45 ? 0.12 : 0.04;
      if (pct <= vW) return raiseAct(h.bet + P * (read.preFold < 0.22 ? 1.5 : 1.1));
      if (pct > 0.55 && pct < 0.8 && rand() < bluffs) return raiseAct(h.bet + P);
      return { type: 'check' };
    }
  }

  /* ---------- range + equity ---------- */
  const range = buildRange(h, seat, read);
  const table = equityTable(me.hole, h.board, range, cfg.iters, rand, t0 + timeMs);
  const noise = cfg.eqNoise ? gauss(rand) * cfg.eqNoise : 0;
  const eqAll = clamp(eqVsTop(table, 0) + noise, 0, 1);
  const eqTop = (f: number) => clamp(eqVsTop(table, f) + noise, 0, 1);
  const bi = h.board.length ? boardInfo(h.board) : null;
  const wet = bi ? bi.wet : false;
  const myDraw = bi ? drawClass(me.hole[0], me.hole[1], bi) : DRAW_NONE;
  const streetsLeft = preflop ? 3 : street === 'flop' ? 2 : street === 'turn' ? 1 : 0;

  /** Equity realisation when the hand continues (out of position realises less). */
  const realise = (eq: number, allIn: boolean) => {
    if (allIn || streetsLeft === 0) return 1;
    const base = ip ? 0.97 : 0.86;
    return clamp(base + (ip ? 0.12 : 0.2) * (eq - 0.5) + (myDraw >= DRAW_STRONG ? 0.04 : 0), 0.7, 1.06);
  };

  /** Fraction of the opponent's range that folds to a bet/raise that costs them `c` into pot `Pp`. */
  const foldFrac = (c: number, Pp: number): number => narrowed(rawFold(c, Pp));
  /*
   * Fold rates are measured over the opponent's usual ranges. A range that is already narrow (they
   * raised, re-raised, or called several bets) is made of hands that keep going: hold the number of
   * continuing hands fixed instead of the fraction.
   */
  const narrowed = (f: number) => {
    const m0 = preflop ? 0.7 : 0.45;
    if (range.mass >= m0) return f;
    return clamp(1 - ((1 - f) * m0) / Math.max(range.mass, 0.02), 0, f);
  };
  const rawFold = (c: number, Pp: number): number => {
    if (c <= 0) return 0;
    if (preflop) {
      if (c >= 0.35 * (opp.stack + opp.street)) {
        // Shove-sized: a Nash-like calling range, widened for players who rarely fold.
        const cont = clamp(nashCall(effBB) * clamp((1 - read.preFold) / (1 - PRIOR.preFold), 0.2, 2.2), 0.03, 1);
        return 1 - cont;
      }
      // Observed fold rate, scaled by this bet's size against the sizes it was observed at.
      return clamp(read.preFold * Math.pow(c / Pp / read.preSize, 0.75), 0, 0.9);
    }
    let f = read.postFold * Math.pow(Math.min(0.85, c / Pp) / read.postSize, 0.75);
    f *= wet ? 0.88 : 1.08;
    if (street === 'river') f *= 1.05;
    return clamp(f, 0, 0.9);
  };
  /** Chance the opponent raises a (non all-in) bet. */
  const raiseRisk = preflop ? clamp(read.preReraise, 0.02, 0.8) : clamp((read.postAggr - 0.1) * 0.6, 0.02, 0.7);

  const opts: Option[] = [];
  const oppMaxTo = opp.street + opp.stack;

  /** EV (relative to folding now) of betting / raising to street total T. */
  const evRaise = (T: number): number => {
    const Tm = Math.min(T, oppMaxTo); // anything the opponent can't match comes back
    const add = Tm - me.street;
    const c = Tm - opp.street;
    const Pp = P + add;
    const allIn = Tm >= me.street + me.stack || Tm >= oppMaxTo;
    const f = foldFrac(c, Pp);
    const eqC = eqTop(f);
    const called = eqC * realise(eqC, allIn) * (Pp + c) - add;
    const evNr = f * P + (1 - f) * called;
    if (allIn) return evNr;
    // If raised, a weak hand gives up its fold equity and the chips it bet.
    return eqAll < 0.5 ? (1 - raiseRisk) * evNr + raiseRisk * -add : evNr;
  };

  if (toCall > 0) {
    opts.push({ action: { type: 'fold' }, ev: 0 });
    const allInCall = toCall >= me.stack || opp.stack === 0;
    let evCall = eqAll * realise(eqAll, allInCall) * (P + toCall) - toCall;
    if (!allInCall && streetsLeft > 0 && streetsLeft < 3 && myDraw >= DRAW_STRONG) {
      // Implied odds: a made draw gets paid by opponents who call.
      const behind = Math.min(me.stack - toCall, opp.stack);
      evCall += (myDraw === DRAW_COMBO ? 0.3 : 0.19) * Math.min(behind, P) * 0.45 * (1 - read.postFold * 0.8);
    }
    if (preflop && !voluntaryPre && !allInCall) {
      // A limp can be raised off a weak hand by the big blind.
      const pR = clamp(0.28 * (read.pfr / PRIOR.pfr), 0.05, 0.9);
      if (eqAll < 0.55) evCall = (1 - pR) * evCall - pR * toCall;
    }
    opts.push({ action: { type: 'call' }, ev: evCall });
  } else {
    // Check. Out of position the opponent may bet into a strong hand (check-raise / check-call value).
    let evCheck = eqAll * realise(eqAll, false) * P;
    const closes = preflop ? true : ip;
    if (!closes && streetsLeft > 0) {
      const pBet = clamp(read.postAggr * 1.25, 0.1, 0.95);
      evCheck += pBet * Math.max(0, eqAll - 0.62) * P * 0.9;
    }
    opts.push({ action: { type: 'check' }, ev: evCheck });
  }

  if (legal.canRaise) {
    const targets = new Set<number>();
    const add = (to: number) => {
      const a = raiseAct(to);
      if (a.type === 'raise') targets.add(a.to);
    };
    const spr = Math.min(me.stack, opp.stack) / Math.max(1, P);
    if (preflop) {
      if (toCall > 0 && !voluntaryPre && seat === h.button) {
        // Short-stacked unopened button: push or (with enough chips) a min-raise.
        add(legal.maxTo);
        if (effBB > 9) add(bb * 2);
      } else if (toCall === 0) {
        add(h.bet + P);
        add(legal.maxTo);
      } else if (eqAll >= (read.preFold > 0.6 && range.mass > 0.5 ? 0 : 0.55)) {
        // Re-raises are for value unless the opponent folds to them a lot (bluff 3-bets get called too often).
        add(h.bet * (ip ? 3 : 3.6));
        add(legal.maxTo);
      }
    } else if (legal.isBet) {
      for (const f of [0.33, 0.66, 1]) add(Math.max(bb, P * f));
      if (spr <= 3) add(legal.maxTo);
    } else {
      add(h.bet + (P + toCall) * 0.75);
      add(h.bet + (P + toCall) * 1.2);
      if (spr <= 4) add(legal.maxTo);
    }
    for (const T of targets) opts.push({ action: { type: 'raise', to: T }, ev: evRaise(T) });
  }

  // Trap: sometimes check a monster out of position to check-raise (keeps checking ranges honest).
  if (cfg.traps && toCall === 0 && !preflop && !ip && streetsLeft > 0 && eqAll > 0.8 && rand() < 0.25 + 0.35 * read.postAggr) {
    return { type: 'check' };
  }

  // Softmax over EV: near-equal options are mixed, clearly worse ones are almost never taken.
  const tau = Math.max(cfg.temp * Math.max(P, 2 * bb), 1e-6);
  let best = -Infinity;
  for (const o of opts) best = Math.max(best, o.ev);
  let sum = 0;
  const ps = opts.map((o) => {
    const p = Math.exp((o.ev - best) / tau);
    sum += p;
    return p;
  });
  let u = rand() * sum;
  for (let i = 0; i < opts.length; i++) {
    u -= ps[i];
    if (u <= 0) return opts[i].action;
  }
  return opts[opts.length - 1].action;
}
