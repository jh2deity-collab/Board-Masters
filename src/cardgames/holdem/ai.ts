/*
 * Hold'em AI, five levels (index 0–4 on CARD_LEVELS.holdem).
 *   Lv.1 입문  — reads only its own made hand; calls a lot, never bluffs.
 *   Lv.2 초급  — Monte-Carlo equity vs a random hand, bets in proportion to strength, loose pot odds.
 *   Lv.3 중급  — preflop chart + position, equity vs a range narrowed by the opponent's preflop
 *               actions, strict pot odds, stack-to-pot ratio, semi-bluffs.
 *   Lv.4 고급  — also narrows the range on every postflop bet, board-texture sizing, bluffs, traps,
 *               and nudges its reads by the opponent's tendencies.
 *   Lv.5 전문가 — expected-value engine (expert.ts): weighted range model, equity vs the continuing
 *               range, fold-equity model fitted to the opponent, push/fold when short, mixed strategy.
 * Every decision is time-boxed (Lv.2–4: 120 ms of simulation, Lv.5: 150 ms) so it never blocks the UI.
 */
import { rankOf, suitOf, type Card } from './cards.ts';
import { categoryOf, score, straightHigh } from './evaluator.ts';
import { other, potSize, legalActions, clampRaise, type HandState, type PlayerAction, type Profile, type Seat } from './engine.ts';
import { preflopEquity, preflopPercentile } from './preflop.ts';
import { decideExpert, type ExpertConfig } from './expert.ts';

export interface AIOptions {
  rand?: () => number;
  /** Cap on Monte-Carlo iterations (defaults per level). */
  maxIters?: number;
  /** Wall-clock budget for the simulation in ms. */
  timeMs?: number;
  /** The opponent's tendencies over the match (used by Lv.5). */
  profile?: Profile;
}

export interface Style {
  iters: number;
  noise: number;
  /** 0 = random opponent hand, 1 = narrowed by preflop actions, 2 = also by postflop bets */
  range: 0 | 1 | 2;
  bluff: number;
  semi: number;
  slow: number;
  /** Fraction of hands the button opens with a raise. */
  open: number;
  /** Fraction it at least limps with. */
  limp: number;
  sizing: 'fixed' | 'basic' | 'texture';
  checkRaise: number;
  adapt: boolean;
  /** Threshold shifts: value-bet, value-raise, calling margin, river value-bet. */
  betAdj?: number;
  raiseAdj?: number;
  callAdj?: number;
  riverAdj?: number;
}

export const STYLES: Style[] = [
  // index 0 is handled by the simple heuristic below; listed for completeness
  { iters: 0, noise: 0, range: 0, bluff: 0, semi: 0, slow: 0, open: 0, limp: 0, sizing: 'fixed', checkRaise: 0, adapt: false },
  { iters: 260, noise: 0.07, range: 0, bluff: 0.03, semi: 0.06, slow: 0, open: 0.35, limp: 0.85, sizing: 'fixed', checkRaise: 0, adapt: false },
  { iters: 700, noise: 0.04, range: 1, bluff: 0.06, semi: 0.22, slow: 0.05, open: 0.6, limp: 0.85, sizing: 'basic', checkRaise: 0.05, adapt: false },
  { iters: 1500, noise: 0.025, range: 2, bluff: 0.12, semi: 0.35, slow: 0.12, open: 0.72, limp: 0.88, sizing: 'texture', checkRaise: 0.12, adapt: false },
  { iters: 3200, noise: 0.012, range: 2, bluff: 0.08, semi: 0.3, slow: 0.1, open: 0.75, limp: 0.9, sizing: 'texture', checkRaise: 0.1, adapt: true, callAdj: 0.03, raiseAdj: 0.05 },
];

/** The two strongest levels use the expected-value engine in expert.ts. */
const EXPERT: Partial<Record<number, ExpertConfig>> = {
  4: { iters: 2400, adapt: true, temp: 0.025, eqNoise: 0, traps: true },
};
/*
 * Level index → heuristic style. Lv.4 uses the adaptive style (formerly the top level); the old
 * non-adaptive Lv.4 style (STYLES[3]) measured dead even with it, so it is no longer on the ladder.
 */
const STYLE_FOR_LEVEL = [0, 1, 2, 4];

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/* ------------------------------------------------------------------ */
/* Draw detection                                                      */
/* ------------------------------------------------------------------ */

export interface DrawInfo {
  flush: boolean;
  /** 2 = open-ended (or double gutshot), 1 = gutshot, 0 = none */
  straight: 0 | 1 | 2;
}

export function drawsOf(hole: readonly Card[], board: readonly Card[]): DrawInfo {
  if (board.length < 3 || board.length >= 5) return { flush: false, straight: 0 };
  const all = [...hole, ...board];
  const sc = [0, 0, 0, 0];
  const holeSuits = new Set(hole.map(suitOf));
  for (const c of all) sc[suitOf(c)]++;
  let flush = false;
  for (let s = 0; s < 4; s++) if (sc[s] === 4 && holeSuits.has(s)) flush = true;
  let mask = 0;
  for (const c of all) mask |= 1 << rankOf(c);
  let straight: 0 | 1 | 2 = 0;
  if (!straightHigh(mask)) {
    let outs = 0;
    for (let r = 2; r <= 14; r++) {
      if (mask & (1 << r)) continue;
      if (straightHigh(mask | (1 << r))) outs++;
    }
    straight = outs >= 2 ? 2 : outs === 1 ? 1 : 0;
  }
  return { flush, straight };
}

/** Korean description of draws for the player's readout. */
export function drawText(hole: readonly Card[], board: readonly Card[]): string | null {
  const d = drawsOf(hole, board);
  const parts: string[] = [];
  if (d.flush) parts.push('플러시 드로우');
  if (d.straight === 2) parts.push('양방 스트레이트 드로우');
  else if (d.straight === 1) parts.push('거트샷');
  return parts.length ? parts.join(' · ') : null;
}

/* ------------------------------------------------------------------ */
/* Opponent range model                                                */
/* ------------------------------------------------------------------ */

interface RangeModel {
  /** Preflop: opponent hands outside the top `pre` fraction get weight `leak`. */
  pre: number;
  leak: number;
  /** Postflop aggression count (bets/raises) and calls of our bets. */
  aggr: number;
  calls: number;
  usePost: boolean;
}

function buildRange(h: HandState, me: Seat, style: Style, profile?: Profile): RangeModel {
  const op = other(me);
  let pre = 1;
  let raises = 0;
  let calledRaise = false;
  let limped = false;
  let aggr = 0;
  let calls = 0;
  for (const a of h.actions) {
    if (a.seat !== op) continue;
    if (a.street === 'preflop') {
      if (a.kind === 'raise' || a.kind === 'bet') raises++;
      else if (a.kind === 'call') {
        const before = h.actions.slice(0, h.actions.indexOf(a));
        if (before.some((b) => b.seat === me && (b.kind === 'raise' || b.kind === 'bet'))) calledRaise = true;
        else limped = true;
      }
    } else if (a.kind === 'bet' || a.kind === 'raise') aggr++;
    else if (a.kind === 'call') calls++;
  }
  if (style.range === 0) return { pre: 1, leak: 1, aggr: 0, calls: 0, usePost: false };
  pre = [1, 0.55, 0.25, 0.1, 0.05][Math.min(raises, 4)];
  if (calledRaise) pre = Math.min(pre, 0.7);
  if (limped) pre = Math.min(pre, 0.9);
  if (style.adapt && profile && profile.hands >= 8) {
    // Loose or hyper-aggressive opponents have wider ranges; tight ones narrower.
    const vpip = profile.vpip / profile.hands;
    const af = profile.aggr / Math.max(1, profile.passive);
    let k = 1;
    if (vpip > 0.8) k *= 1.35;
    else if (vpip < 0.45) k *= 0.8;
    if (af > 2.5) k *= 1.25;
    pre = Math.min(1, pre * k);
    if (af > 2.5) aggr = Math.max(0, aggr - 1);
  }
  return { pre, leak: 0.06, aggr, calls, usePost: style.range === 2 };
}

/* ------------------------------------------------------------------ */
/* Monte-Carlo equity                                                  */
/* ------------------------------------------------------------------ */

function postWeight(hole0: Card, hole1: Card, board: readonly Card[], boardCat: number, r: RangeModel): number {
  if (!r.usePost || board.length < 3 || (r.aggr === 0 && r.calls === 0)) return 1;
  const cards = [hole0, hole1, ...board];
  const cat = categoryOf(score(cards));
  let tier: 0 | 1 | 2; // 0 air, 1 medium (pair / draw), 2 strong
  if (cat >= 2 && cat > boardCat) tier = 2;
  else if (cat > boardCat) {
    // pair: top pair or overpair counts as strong
    let topBoard = 0;
    for (const c of board) topBoard = Math.max(topBoard, rankOf(c));
    const pairStrong = rankOf(hole0) === rankOf(hole1) ? rankOf(hole0) > topBoard : Math.max(rankOf(hole0), rankOf(hole1)) >= topBoard && (rankOf(hole0) === topBoard || rankOf(hole1) === topBoard);
    tier = pairStrong ? 2 : 1;
  } else {
    const d = drawsOf([hole0, hole1], board);
    tier = d.flush || d.straight === 2 ? 1 : 0;
  }
  if (tier === 2) return 1;
  if (tier === 1) return Math.pow(0.7, r.aggr) * Math.pow(0.9, r.calls);
  return Math.pow(0.28, r.aggr) * Math.pow(0.55, r.calls);
}

export function estimateEquity(
  hole: readonly Card[],
  board: readonly Card[],
  range: RangeModel | null,
  iters: number,
  rand: () => number,
  deadline: number,
): number {
  const used = new Set<number>([...hole, ...board]);
  const rest: Card[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) rest.push(c);
  const need = 5 - board.length;
  const me = new Array<number>(7);
  const op = new Array<number>(7);
  me[0] = hole[0];
  me[1] = hole[1];
  for (let i = 0; i < board.length; i++) {
    me[2 + i] = board[i];
    op[2 + i] = board[i];
  }
  const boardCat = boardCategory(board);
  const n = rest.length;
  let win = 0;
  let done = 0;
  for (let it = 0; it < iters; it++) {
    // opponent hand (rejection-sampled from the range)
    let tries = 0;
    for (;;) {
      const i = Math.floor(rand() * n);
      let t = rest[0];
      rest[0] = rest[i];
      rest[i] = t;
      const j = 1 + Math.floor(rand() * (n - 1));
      t = rest[1];
      rest[1] = rest[j];
      rest[j] = t;
      if (!range || tries++ > 30) break;
      let w = preflopPercentile(rest[0], rest[1]) <= range.pre ? 1 : range.leak;
      if (w > 0 && range.usePost) w *= postWeight(rest[0], rest[1], board, boardCat, range);
      if (rand() < w) break;
    }
    op[0] = rest[0];
    op[1] = rest[1];
    for (let k = 0; k < need; k++) {
      const p = 2 + k + Math.floor(rand() * (n - 2 - k));
      const t = rest[2 + k];
      rest[2 + k] = rest[p];
      rest[p] = t;
      me[2 + board.length + k] = rest[2 + k];
      op[2 + board.length + k] = rest[2 + k];
    }
    const a = score(me);
    const b = score(op);
    win += a > b ? 1 : a === b ? 0.5 : 0;
    done++;
    if ((it & 31) === 31 && now() > deadline) break;
  }
  return done ? win / done : 0.5;
}

/** Made-hand category of the board alone (pairs/trips on board are shared by both players). */
function boardCategory(board: readonly Card[]): number {
  const cnt = new Map<number, number>();
  for (const c of board) cnt.set(rankOf(c), (cnt.get(rankOf(c)) ?? 0) + 1);
  const v = [...cnt.values()].sort((a, b) => b - a);
  if (v[0] >= 3) return v[1] >= 2 ? 6 : 3;
  if (v[0] === 2) return v[1] === 2 ? 2 : 1;
  return 0;
}

/* ------------------------------------------------------------------ */
/* Decision                                                            */
/* ------------------------------------------------------------------ */

function gauss(rand: () => number) {
  return (rand() + rand() + rand() - 1.5) * 1.15;
}

const round5 = (x: number) => Math.round(x / 5) * 5;

function isWetBoard(board: readonly Card[]): boolean {
  const sc = [0, 0, 0, 0];
  for (const c of board) sc[suitOf(c)]++;
  if (Math.max(...sc) >= 2) return true;
  const rs = board.map(rankOf).sort((a, b) => a - b);
  for (let i = 1; i < rs.length; i++) if (rs[i] - rs[i - 1] <= 2 && rs[i] !== rs[i - 1]) return true;
  return false;
}

export function decideAI(h: HandState, level: number, opts: AIOptions = {}): PlayerAction {
  const legal = legalActions(h);
  if (!legal || h.toAct === null) throw new Error('AI asked to act with no action pending');
  const rand = opts.rand ?? Math.random;
  const seat = h.toAct;
  const lv = Math.max(0, Math.min(4, Math.round(level)));
  if (lv === 0) return beginner(h, seat, rand);
  const ex = EXPERT[lv];
  if (ex) return decideExpert(h, ex, rand, ex.adapt ? opts.profile : undefined, opts.timeMs ?? 150);
  return heuristic(h, STYLE_FOR_LEVEL[lv], seat, rand, opts);
}

/** Lv.2–4: equity-threshold heuristics (`lv` here is the style index). */
function heuristic(h: HandState, lv: number, seat: Seat, rand: () => number, opts: AIOptions): PlayerAction {
  const legal = legalActions(h)!;
  const style = STYLES[lv];
  const me = h.seats[seat];
  const op = h.seats[other(seat)];
  const pot = potSize(h);
  const toCall = legal.callAmount;
  const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
  const effBehind = Math.min(me.stack - toCall, op.stack);
  const spr = effBehind / Math.max(1, pot + toCall);
  const inPos = seat === h.button; // postflop position
  const street = h.street;
  const bb = h.bb;
  const preflop = street === 'preflop';
  const opRaisedPre = h.actions.some((a) => a.seat !== seat && a.street === 'preflop' && (a.kind === 'raise' || a.kind === 'bet'));

  const raiseTo = (to: number): PlayerAction => {
    let t = clampRaise(h, round5(to));
    const allIn = me.street + me.stack;
    // Committing most of the stack anyway: just move in (stronger levels).
    if (lv >= 2 && t >= 0.6 * allIn) t = legal.maxTo;
    if (lv >= 2 && Math.min(allIn, op.street + op.stack) <= t) t = Math.min(legal.maxTo, Math.max(legal.minTo, op.street + op.stack));
    return { type: 'raise', to: t };
  };
  const passive = (): PlayerAction => (legal.canCheck ? { type: 'check' } : { type: 'fold' });
  const call = (): PlayerAction => (legal.canCall ? { type: 'call' } : { type: 'check' });

  // Sizing as a fraction of the pot (after calling, for raises).
  const sized = (frac: number): PlayerAction => {
    if (legal.isBet) return raiseTo(Math.max(bb, pot * frac));
    return raiseTo(h.bet + (pot + toCall) * frac);
  };

  /* ---------- preflop chart decisions (Lv.3+) ---------- */
  const pct = preflopPercentile(me.hole[0], me.hole[1]);
  if (preflop && lv >= 2 && !opRaisedPre) {
    if (seat === h.button && toCall > 0) {
      // Unopened button (small blind): raise / limp / fold by the chart.
      if (pct <= style.open) {
        if (lv >= 4 && pct <= 0.06 && rand() < 0.12) return call(); // occasional limp-trap
        return legal.canRaise ? raiseTo(bb * (lv >= 3 ? 2.5 : 3)) : call();
      }
      if (pct <= style.limp) return call();
      return passive();
    }
    if (seat !== h.button && toCall === 0) {
      // Big blind after a limp.
      if (legal.canRaise && pct <= (lv >= 4 ? 0.3 : 0.25)) return raiseTo(h.bet + pot * (lv >= 4 ? 1.1 : 1));
      if (legal.canRaise && lv >= 3 && pct > 0.7 && rand() < style.bluff * 0.6) return raiseTo(h.bet + pot);
      return { type: 'check' };
    }
  }
  if (preflop && lv === 1 && !opRaisedPre) {
    const e = preflopEquity(me.hole[0], me.hole[1]) + gauss(rand) * style.noise;
    if (legal.canRaise && e >= 0.6) return raiseTo(bb * 3);
    if (e >= 0.42 || toCall === 0) return toCall === 0 ? { type: 'check' } : call();
    return passive();
  }

  /* ---------- equity vs range ---------- */
  const range = buildRange(h, seat, style, opts.profile);
  const deadline = now() + (opts.timeMs ?? 120);
  const iters = opts.maxIters ?? style.iters;
  const rawEq = estimateEquity(me.hole, h.board, style.range === 0 ? null : range, iters, rand, deadline);
  const eq = Math.max(0, Math.min(1, rawEq + gauss(rand) * style.noise));
  const draws = drawsOf(me.hole, h.board);
  const hasDraw = !preflop && street !== 'river' && (draws.flush || draws.straight === 2);
  const wet = h.board.length >= 3 && isWetBoard(h.board);

  // bet-size fraction
  const valueFrac = (): number => {
    if (style.sizing === 'fixed') return 0.6;
    if (style.sizing === 'basic') return 0.5 + Math.max(0, eq - 0.6) * 0.8;
    if (preflop) return 0.9;
    if (street === 'river') return eq > 0.85 ? 0.9 : 0.66;
    return wet ? 0.75 : 0.5;
  };
  const bluffFrac = (): number => (style.sizing === 'texture' ? (street === 'river' ? 0.66 : wet ? 0.7 : 0.5) : 0.6);

  // Opponent folds a lot → bluff more (Lv.5).
  let bluffRate = style.bluff;
  if (style.adapt && opts.profile && opts.profile.hands >= 8) {
    const fr = opts.profile.folds / Math.max(1, opts.profile.folds + opts.profile.passive + opts.profile.aggr);
    bluffRate *= fr > 0.35 ? 1.6 : fr < 0.15 ? 0.4 : 1;
  }
  if (lv >= 2) bluffRate *= inPos ? 1.25 : 0.75;

  if (toCall > 0) {
    // Facing a bet or raise.
    let need = potOdds + (style.callAdj ?? 0);
    if (lv >= 2) {
      if (hasDraw && spr > 1.5) need -= 0.04; // implied odds
      if (!inPos && !preflop) need += 0.02;
    } else {
      need -= 0.05; // Lv.2 calls a little too loosely
    }
    const raiseThr = (preflop ? (lv >= 3 ? 0.6 : 0.64) : lv >= 3 ? 0.72 : 0.76) + (style.raiseAdj ?? 0);
    if (legal.canRaise && eq >= raiseThr) {
      if (rand() < style.slow && spr > 1.5 && street !== 'river') return call();
      if (lv >= 2 && spr < 1.3) return { type: 'raise', to: legal.maxTo };
      if (preflop) return raiseTo(h.bet * (inPos ? 3 : 3.5));
      return sized(valueFrac());
    }
    if (eq >= need) {
      if (lv >= 2 && legal.canRaise && spr < 0.8 && eq > 0.55) return { type: 'raise', to: legal.maxTo };
      return call();
    }
    if (legal.canRaise && hasDraw && eq >= 0.25 && rand() < style.semi * (lv >= 3 && !inPos ? 1.2 : 0.8)) return sized(bluffFrac());
    if (legal.canRaise && lv >= 3 && !preflop && eq < 0.3 && rand() < bluffRate * 0.35) return sized(bluffFrac());
    // Small bets get looser defence from stronger levels (they know a min-bet is cheap).
    if (lv >= 3 && potOdds < 0.2 && eq >= potOdds * 0.8 && rand() < 0.5) return call();
    return { type: 'fold' };
  }

  // Nobody has bet: check or bet.
  if (!legal.canRaise) return { type: 'check' };
  const betThr = (lv >= 2 ? (inPos ? 0.56 : 0.6) : 0.62) + (style.betAdj ?? 0) + (street === 'river' ? (style.riverAdj ?? 0) : 0);
  if (eq >= betThr) {
    // Trap with monsters sometimes (and check-raise out of position).
    if (eq > 0.82 && street !== 'river' && rand() < style.slow + (!inPos ? style.checkRaise * 0.5 : 0)) return { type: 'check' };
    if (lv >= 2 && spr < 1 && eq > 0.6) return { type: 'raise', to: legal.maxTo };
    return sized(valueFrac());
  }
  if (hasDraw && rand() < style.semi) return sized(bluffFrac());
  if (lv >= 2 && !preflop && eq < 0.42 && rand() < bluffRate) return sized(bluffFrac());
  return { type: 'check' };
}

/* ------------------------------------------------------------------ */
/* Lv.1 — made-hand heuristic                                          */
/* ------------------------------------------------------------------ */

function beginner(h: HandState, seat: Seat, rand: () => number): PlayerAction {
  const legal = legalActions(h)!;
  const me = h.seats[seat];
  const [a, b] = me.hole;
  let s: number;
  if (h.board.length === 0) {
    const ra = rankOf(a);
    const rb = rankOf(b);
    s = ra === rb ? 0.6 + ra / 35 : (ra + rb) / 30 + (suitOf(a) === suitOf(b) ? 0.05 : 0);
  } else {
    // Counts the board's pairs as its own — a classic beginner mistake.
    const cat = categoryOf(score([a, b, ...h.board]));
    s = cat === 0 ? (Math.max(rankOf(a), rankOf(b)) === 14 ? 0.35 : 0.25) : cat === 1 ? 0.55 : cat === 2 ? 0.75 : 0.9;
  }
  s += (rand() - 0.5) * 0.3;
  const pot = potSize(h);
  if (legal.callAmount > 0) {
    if (legal.canRaise && s > 0.82 && rand() < 0.5) return { type: 'raise', to: clampRaise(h, h.bet * 2.5) };
    if (s > 0.5) return { type: 'call' };
    if (legal.callAmount <= h.bb) return { type: 'call' };
    if (rand() < 0.12) return { type: 'call' };
    return { type: 'fold' };
  }
  if (legal.canRaise && s > 0.7) return { type: 'raise', to: clampRaise(h, Math.max(h.bb, round5(pot * 0.5))) };
  return { type: 'check' };
}
