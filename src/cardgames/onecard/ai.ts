/*
 * 원카드 AI — five levels: heuristics (Lv.1–3) and determinized Monte Carlo search (Lv.4–5).
 *
 *  Lv.1 입문   any legal card at random; forgets '원카드' often
 *  Lv.2 초급   saves attack cards & jokers for defence, follows the suit it holds most of
 *               (but spends 7s carelessly and names their own suit)
 *  Lv.3 중급   + keeps 7s as the way out of a suit and names its longest suit, plans K/J/Q extra turns
 *               and same-rank runs, looks a few plays ahead for a way to go out
 *  Lv.4 고급   + card counting: tracks every card played and what each opponent was seen to lack
 *               (draws, suits named with a 7) to estimate whether the next player can answer; attacks
 *               when the victim is low on cards; checks its top 3 ideas with a short look-ahead (12 deals)
 *  Lv.5 전문가 + samples opponents' hands consistent with everything it has seen (missing suits /
 *               jokers, named suits) and plays out its top 5 ideas, every 7-suit and holding back over
 *               48 deals — which also covers targeting the leader and endgame sequencing;
 *               never forgets '원카드' and always catches a miss
 */
import { SUITS, cardKey, createDeck, shuffle } from '../shared/types.ts';
import type { Suit } from '../shared/types.ts';
import {
  type Card,
  type OCState,
  activeSeats,
  attackPower,
  canEndChain,
  drawCards,
  endChain,
  legalPlays,
  nextSeat,
  playCard,
  resolveCall,
  topCard,
} from './engine.ts';

export type AIMove = { type: 'play'; index: number; suit?: Suit } | { type: 'draw' } | { type: 'pass' };

/** Chance that the AI declares '원카드' itself when it goes down to one card. */
export const DECLARE_RATE = [0.45, 0.65, 0.8, 0.95, 1];
/** Chance that the AI notices an opponent who forgot to declare. */
export const CATCH_RATE = [0.15, 0.35, 0.55, 0.85, 1];
/** Score noise per level. */
const NOISE = [0, 2.2, 1.6, 0.25, 0.1];

const clampLevel = (l: number) => Math.max(0, Math.min(4, Math.round(Number.isFinite(l) ? l : 2)));

const FULL_DECK = createDeck(true);
const isStd = (c: Card): c is Extract<Card, { kind: 'std' }> => c.kind === 'std';
const is7 = (c: Card) => c.kind === 'std' && c.rank === 7;

/* ------------------------------------------------------------------ */
/* What a seat can know                                                 */
/* ------------------------------------------------------------------ */

interface View {
  s: OCState;
  seat: number;
  level: number;
  /** Cards this seat cannot see (opponents' hands + draw pile). Lv.4+ subtracts the discard pile too. */
  unseen: Card[];
  two: boolean;
}

function makeView(s: OCState, seat: number, level: number): View {
  const mine = new Set(s.players[seat].hand.map(cardKey));
  const gone = level >= 3 ? new Set(s.discard.map(cardKey)) : new Set([cardKey(topCard(s))]);
  const unseen = FULL_DECK.filter((c) => !mine.has(cardKey(c)) && !gone.has(cardKey(c)));
  return { s, seat, level, unseen, two: activeSeats(s).length === 2 };
}

/** Estimated probability that seat `v` holds at least one card satisfying `pred`. */
function pHolds(view: View, v: number, pred: (c: Card) => boolean): number {
  const { s, level } = view;
  const h = s.players[v].hand.length;
  if (h === 0) return 0;
  const P = Math.max(view.unseen.length, h);
  const intel = s.intel[v];
  let none = 1;
  let named = false;
  for (const c of view.unseen) {
    if (!pred(c)) continue;
    let n = h;
    if (level >= 3) {
      const k = intel.lack[c.kind === 'joker' ? 'JK' : c.suit];
      if (k !== undefined) n = Math.min(h, k);
      if (c.kind === 'std' && intel.named === c.suit) named = true;
    }
    none *= 1 - Math.min(0.98, n / P);
  }
  const p = 1 - none;
  return named ? Math.max(p, 0.8) : p;
}

/** Cards that answer a play: legal for the next player after `card` lands with `suit` and stack `attack`. */
function answers(card: Card, suit: Suit | null, attack: number): (c: Card) => boolean {
  const pw = attackPower(card);
  return (c: Card) => {
    if (attack > 0) {
      const p = attackPower(c);
      if (p === 0 || p < pw) return false;
    }
    if (c.kind === 'joker' || suit === null) return true;
    if (c.suit === suit) return true;
    return isStd(card) && card.rank === c.rank;
  };
}

/** How much each opponent matters right now (the closer to going out, the more). */
function threat(view: View, v: number): number {
  const s = view.s;
  if (v === view.seat) return 0;
  const h = s.players[v].hand.length;
  const others = activeSeats(s).filter((i) => i !== view.seat);
  const lead = Math.min(...others.map((i) => s.players[i].hand.length));
  let w = 1 + Math.max(0, 5 - h) * 0.45;
  if (!view.two && view.level >= 3 && h === lead) w += 0.5;
  return w;
}

/** The player who must answer `c` (ignoring same-rank runs). */
function victimOf(s: OCState, seat: number, c: Card, two: boolean, count = 1): number {
  if (isStd(c) && s.attack === 0 && attackPower(c) === 0) {
    if (c.rank === 13 || (two && (c.rank === 11 || c.rank === 12))) return seat;
    if (c.rank === 11) return nextSeat(s, seat, 1 + count);
    if (c.rank === 12) return nextSeat(s, seat, 1, (count % 2 === 1 ? -s.direction : s.direction) as 1 | -1);
  }
  return nextSeat(s, seat, 1);
}

/** Value of keeping an attack card / joker in hand for defence. */
function keepValue(c: Card): number {
  if (c.kind === 'joker') return c.color === 'red' ? 5.5 : 4;
  const p = attackPower(c);
  return p >= 5 ? 3.6 : p === 3 ? 2.6 : p === 2 ? 1.9 : 0;
}

/* ------------------------------------------------------------------ */
/* Going out: short search over this turn's plays                       */
/* ------------------------------------------------------------------ */

function continueState(s: OCState, seat: number): OCState {
  return s.pendingCall === seat ? resolveCall(s, seat) : s;
}

function selfMoves(s: OCState, seat: number): AIMove[] {
  const out: AIMove[] = [];
  const hand = s.players[seat].hand;
  for (const i of legalPlays(s, seat)) {
    const c = hand[i];
    if (isStd(c) && c.rank === 7 && s.attack === 0) for (const suit of SUITS) out.push({ type: 'play', index: i, suit });
    else out.push({ type: 'play', index: i });
  }
  if (canEndChain(s, seat)) out.push({ type: 'pass' });
  return out;
}

const applyMove = (s: OCState, seat: number, m: AIMove, rng: () => number = Math.random): OCState =>
  m.type === 'play' ? playCard(s, seat, m.index, m.suit) : m.type === 'pass' ? endChain(s, seat) : drawCards(s, seat, rng);

/** Depth-limited search for a sequence of own moves that empties the hand within this turn. */
function findFinish(s: OCState, seat: number, depth: number, budget = { n: 400 }): AIMove | null {
  if (depth <= 0 || budget.n <= 0) return null;
  for (const m of selfMoves(s, seat)) {
    if (--budget.n <= 0) return null;
    const after = applyMove(s, seat, m);
    if (after.over) {
      if (after.winner === seat) return m;
      continue;
    }
    const cont = continueState(after, seat);
    if (cont.current === seat && findFinish(cont, seat, depth - (m.type === 'pass' ? 0 : 1), budget)) return m;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Heuristic move scoring                                               */
/* ------------------------------------------------------------------ */

function bestSuit(view: View, rest: Card[], victim: number): Suit {
  const score: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of rest) {
    if (!isStd(c)) continue;
    score[c.suit] += 1 + (attackPower(c) > 0 ? 0.25 : 0);
  }
  if (view.level >= 3 && victim !== view.seat && WT.sevenVictim > 0) {
    const w = threat(view, victim);
    for (const suit of SUITS) {
      const stuck = 1 - pHolds(view, victim, (c) => c.kind === 'joker' || (isStd(c) && (c.suit === suit || c.rank === 7)));
      score[suit] += stuck * WT.sevenVictim * w;
    }
  }
  let best: Suit = SUITS[0];
  for (const suit of SUITS) if (score[suit] > score[best]) best = suit;
  return best;
}

/** Can the seat keep playing after `c` lands (for K / 1:1 J·Q)? */
function canFollow(rest: Card[], c: Card): boolean {
  return rest.some((r) => r.kind === 'joker' || (isStd(c) && isStd(r) && (r.suit === c.suit || r.rank === c.rank)));
}

interface Scored {
  move: AIMove;
  score: number;
}

/** Scoring weights (tuned with AI-vs-AI simulations). */
const WT = {
  suit: 0.8, // per card of the played card's suit still in hand (play your long suit)
  keep: 1, // reluctance to spend attack cards / jokers when not under attack
  atkLow: 4, // attack a player who is down to `atkCards` cards
  atkCards: 2,
  seven: 2, // a 7 is the way out of a suit we don't hold — keep it
  extra: 1.5, // K (and J/Q in 1:1) with a follow-up
  extraNo: 1, // ... without one (we'll have to draw)
  joker: 1,
  stuck: 1, // Lv.4: chance the next player can't answer (draws / takes the stack)
  atkStuck: 0, // Lv.4: attack when the victim likely can't defend
  leader: 1.5, // Lv.4: J/Q aimed at the leader in multiplayer
  lastJoker: 0, // keep a joker as the last card
  defRisk: 0, // Lv.4: defend with the card that is hardest to bounce back
  sevenVictim: 1.5, // Lv.4: name a suit the next player is missing
};

/** Stop a same-rank run? Right with J/Q/K in 1:1 (each card alone gives another turn) or to keep attack cards. */
function shouldStopRun(s: OCState, seat: number, two: boolean): boolean {
  const chain = s.chain!;
  if (chain.rank === 13 || (two && (chain.rank === 11 || chain.rank === 12))) return true;
  if (s.attack === 0 && (chain.rank === 1 || chain.rank === 2)) {
    return s.players[nextSeat(s, seat, 1)].hand.length > WT.atkCards;
  }
  return false;
}

function scoreMoves(view: View, rng: () => number): Scored[] {
  const { s, seat, level, two } = view;
  const hand = s.players[seat].hand;
  const legal = legalPlays(s, seat);
  const defending = s.attack > 0;
  const out: Scored[] = [];
  const counts: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of hand) if (isStd(c)) counts[c.suit]++;
  const smart = level >= 3;

  for (const i of legal) {
    const c = hand[i];
    const rest = hand.filter((_, k) => k !== i);
    const power = attackPower(c);
    const count = (s.chain?.count ?? 0) + 1;
    const victim = victimOf(s, seat, c, two, count);
    const vCards = s.players[victim].hand.length;
    let suit: Suit | undefined;
    let sc = 0;

    if (isStd(c) && c.rank === 7 && !defending) suit =level >= 2 ? bestSuit(view, rest, nextSeat(s, seat, 1)) : c.suit;
    const resultSuit: Suit | null = c.kind === 'joker' ? null : (suit ?? c.suit);
    const pStuck = smart && victim !== seat ? 1 - pHolds(view, victim, answers(c, resultSuit, s.attack + power)) : 0;

    if (isStd(c)) sc += counts[c.suit] * WT.suit * (level >= 1 ? 1 : 0.3);
    if (defending) {
      sc -= keepValue(c);
      if (smart) {
        sc += pStuck * WT.defRisk * threat(view, victim);
      }
    } else if (power > 0) {
      if (level >= 3 && vCards <= WT.atkCards && victim !== seat) sc += WT.atkLow + (WT.atkCards - vCards);
      else sc -= keepValue(c) * WT.keep + 1;
      if (smart) sc += pStuck * power * WT.atkStuck * threat(view, victim);
    } else if (isStd(c)) {
      if (smart) sc += pStuck * WT.stuck * threat(view, victim);
      if (c.rank === 7 && level >= 2) sc -= WT.seven;
      if (level >= 2 && (c.rank === 13 || (two && (c.rank === 11 || c.rank === 12)))) {
        sc += canFollow(rest, c) || rest.some((r) => isStd(r) && r.rank === c.rank) ? WT.extra : -WT.extraNo;
      }
      if (smart && !two && c.rank === 11) sc += (threat(view, nextSeat(s, seat, 1)) - 1) * WT.leader;
      if (smart && !two && c.rank === 12) sc += (threat(view, nextSeat(s, seat, 1)) - threat(view, victim)) * WT.leader;
    }
    if (c.kind === 'joker' && !defending && power === 0) sc -= WT.joker;
    if (level >= 2 && rest.length === 1 && rest[0].kind === 'joker') sc += WT.lastJoker;

    sc += (rng() * 2 - 1) * NOISE[level];
    out.push({ move: { type: 'play', index: i, suit }, score: sc });
  }
  return out;
}

function heuristicMove(s: OCState, seat: number, level: number, rng: () => number): AIMove {
  const legal = legalPlays(s, seat);
  if (legal.length === 0) return canEndChain(s, seat) ? { type: 'pass' } : { type: 'draw' };
  const hand = s.players[seat].hand;
  if (level === 0) {
    if (s.chain && rng() < 0.4) return { type: 'pass' };
    const index = legal[Math.floor(rng() * legal.length)];
    const c = hand[index];
    return { type: 'play', index, suit: isStd(c) && c.rank === 7 ? SUITS[Math.floor(rng() * 4)] : undefined };
  }
  if (level >= 2) {
    const fin = findFinish(s, seat, Math.min(level >= 3 ? 6 : 3, hand.length), { n: level >= 3 ? 600 : 120 });
    if (fin) return fin;
  }
  if (s.chain && canEndChain(s, seat) && level >= 1 && shouldStopRun(s, seat, activeSeats(s).length === 2)) return { type: 'pass' };
  const scored = scoreMoves(makeView(s, seat, level), rng);
  let best = scored[0];
  for (const x of scored) if (x.score > best.score) best = x;
  return best.move;
}

/* ------------------------------------------------------------------ */
/* Fast rollout policy (no state copies for evaluation)                 */
/* ------------------------------------------------------------------ */

function fastMove(s: OCState, seat: number, rng: () => number): AIMove {
  const legal = legalPlays(s, seat);
  if (legal.length === 0) return canEndChain(s, seat) ? { type: 'pass' } : { type: 'draw' };
  const hand = s.players[seat].hand;
  const two = activeSeats(s).length === 2;
  const victimCards = s.players[nextSeat(s, seat, 1)].hand.length;
  if (s.chain) {
    const jqk = s.chain.rank === 13 || (two && (s.chain.rank === 11 || s.chain.rank === 12));
    if (jqk || (s.attack === 0 && attackPower(hand[legal[0]]) > 0 && victimCards > 2)) return { type: 'pass' };
  }
  const counts: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of hand) if (isStd(c)) counts[c.suit]++;
  let best = legal[0];
  let bestScore = -Infinity;
  for (const i of legal) {
    const c = hand[i];
    let sc = rng() * 0.5;
    const p = attackPower(c);
    if (s.attack > 0) sc -= keepValue(c);
    else if (p > 0) sc += victimCards <= 2 ? 4 : -keepValue(c) - 1;
    if (isStd(c)) {
      sc += counts[c.suit] * 0.8;
      if (c.rank === 7) sc -= 2;
      if (c.rank === 13 || (two && (c.rank === 11 || c.rank === 12))) sc += 1.5;
    } else sc -= 1;
    if (sc > bestScore) {
      bestScore = sc;
      best = i;
    }
  }
  const c = hand[best];
  let suit: Suit | undefined;
  if (isStd(c) && c.rank === 7 && s.attack === 0) {
    suit = c.suit;
    for (const x of SUITS) if (counts[x] - (x === c.suit ? 1 : 0) > counts[suit] - (suit === c.suit ? 1 : 0)) suit = x;
  }
  return { type: 'play', index: best, suit };
}

/* ------------------------------------------------------------------ */
/* Lv.5: Monte Carlo over hands consistent with what has been seen      */
/* ------------------------------------------------------------------ */

interface MCConfig {
  /** Sampled deals of the unseen cards. */
  worlds: number;
  /** Heuristic's best N moves are searched (plus every suit for a 7, and holding back). */
  cands: number;
  /** Use the public inferences (missing suits / jokers, named suits) when sampling. */
  infer: boolean;
  /** Stop sampling after this long (keeps the UI responsive on slow devices); at least 10 worlds always run. */
  budgetMs: number;
}

/** Lv.4: a short look-ahead on top of the heuristic. Lv.5: the full search. */
const MC: Record<3 | 4, MCConfig> = {
  3: { worlds: 12, cands: 3, infer: false, budgetMs: 60 },
  4: { worlds: 48, cands: 5, infer: true, budgetMs: 150 },
};
const MC_DEPTH = 40;

/**
 * Re-deal everything this seat can't see (opponents' hands + draw pile), keeping hand sizes and
 * respecting the public inferences: a seat that was seen to lack a suit (or jokers) gets at most as
 * many of those as it has drawn since, and a seat that named a suit with a 7 gets at least one of it.
 */
function determinize(s: OCState, seat: number, rng: () => number, infer: boolean): OCState {
  const pool: Card[] = [...s.draw];
  s.players.forEach((p, i) => {
    if (i !== seat) pool.push(...p.hand);
  });
  const mixed = shuffle(pool, rng);
  const taken = new Array<boolean>(mixed.length).fill(false);
  const hands: Card[][] = s.players.map((p, i) => (i === seat ? p.hand.slice() : []));
  const order = s.players
    .map((_, i) => i)
    .filter((i) => i !== seat && s.players[i].hand.length > 0)
    .sort((a, b) => (infer ? Object.keys(s.intel[b].lack).length - Object.keys(s.intel[a].lack).length : 0));
  for (const i of order) {
    const need = s.players[i].hand.length;
    const { lack, named } = infer ? s.intel[i] : { lack: {}, named: null };
    const cap: Partial<Record<Suit | 'JK', number>> = { ...lack };
    const take = (k: number) => {
      taken[k] = true;
      hands[i].push(mixed[k]);
      const key = mixed[k].kind === 'joker' ? 'JK' : (mixed[k] as { suit: Suit }).suit;
      if (cap[key] !== undefined) cap[key] = cap[key]! - 1;
    };
    if (named && (cap[named] === undefined || cap[named]! > 0)) {
      const k = mixed.findIndex((c, j) => !taken[j] && c.kind === 'std' && c.suit === named);
      if (k >= 0) take(k);
    }
    for (let k = 0; k < mixed.length && hands[i].length < need; k++) {
      if (taken[k]) continue;
      const c = mixed[k];
      const key = c.kind === 'joker' ? 'JK' : c.suit;
      if (cap[key] !== undefined && cap[key]! <= 0) continue;
      take(k);
    }
    // Inferences can be inconsistent with reality (voluntary draws): fill up regardless.
    for (let k = 0; k < mixed.length && hands[i].length < need; k++) if (!taken[k]) take(k);
  }
  const draw = mixed.filter((_, k) => !taken[k]);
  const players = s.players.map((p, i) => ({ ...p, hand: hands[i] }));
  return { ...s, players, draw, log: [] };
}

function rollout(s0: OCState, seat: number, rng: () => number): number {
  let s = s0;
  for (let ply = 0; ply < MC_DEPTH && !s.over; ply++) {
    if (s.pendingCall !== null) {
      s = resolveCall(s, s.pendingCall, rng);
      continue;
    }
    const cur = s.current;
    s = applyMove(s, cur, fastMove(s, cur, rng), rng);
  }
  if (s.over) return s.winner === seat ? 1 : 0;
  if (s.players[seat].out) return 0;
  const mine = s.players[seat].hand.length;
  const opp = activeSeats(s).filter((i) => i !== seat).map((i) => s.players[i].hand.length);
  const fair = 1 / (opp.length + 1);
  const minOpp = Math.min(...opp);
  return Math.max(0, Math.min(1, fair + (minOpp - mine) * 0.06));
}

/** Small seeded generator so every candidate move is played out with the same luck (common random numbers). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sameMove = (a: AIMove, b: AIMove) =>
  a.type === b.type && (a.type !== 'play' || (b.type === 'play' && a.index === b.index && a.suit === b.suit));

function monteCarloMove(s: OCState, seat: number, level: 3 | 4, rng: () => number): AIMove {
  const cfg = MC[level];
  const view = makeView(s, seat, level);
  const scored = scoreMoves(view, rng).sort((a, b) => b.score - a.score);
  if (scored.length === 0) return canEndChain(s, seat) ? { type: 'pass' } : { type: 'draw' };
  const hand = s.players[seat].hand;
  const cands: AIMove[] = [];
  const add = (m: AIMove) => {
    if (!cands.some((x) => sameMove(x, m))) cands.push(m);
  };
  for (const x of scored.slice(0, cfg.cands)) {
    add(x.move);
    // 7s: try every suit (the heuristic only proposes one).
    if (x.move.type === 'play') {
      const c = hand[x.move.index];
      if (is7(c) && s.attack === 0) for (const suit of SUITS) add({ type: 'play', index: x.move.index, suit });
    }
  }
  if (canEndChain(s, seat)) add({ type: 'pass' });
  // Holding back: take the stack / draw instead of spending the last defence.
  if (!s.chain && (s.attack > 0 || legalPlays(s, seat).every((i) => attackPower(hand[i]) > 0))) add({ type: 'draw' });
  if (cands.length === 1) return cands[0];

  const totals = cands.map(() => 0);
  totals[0] = 0.03 * cfg.worlds; // the heuristic's favourite wins ties
  const started = Date.now();
  for (let r = 0; r < cfg.worlds; r++) {
    if (r >= 10 && Date.now() - started > cfg.budgetMs) break;
    const world = determinize(s, seat, rng, cfg.infer);
    const seed = Math.floor(rng() * 4294967296);
    cands.forEach((m, ci) => {
      const luck = seeded(seed);
      totals[ci] += rollout(applyMove(world, seat, m, luck), seat, luck);
    });
  }
  let best = 0;
  for (let i = 1; i < cands.length; i++) if (totals[i] > totals[best]) best = i;
  return cands[best];
}

export function chooseAIMove(s: OCState, seat: number, levelIn: number, rng: () => number = Math.random): AIMove {
  const level = clampLevel(levelIn);
  if (level >= 3) {
    const legal = legalPlays(s, seat);
    if (legal.length === 0) return canEndChain(s, seat) ? { type: 'pass' } : { type: 'draw' };
    const fin = findFinish(s, seat, Math.min(7, s.players[seat].hand.length), { n: level >= 4 ? 800 : 400 });
    if (fin) return fin;
    return monteCarloMove(s, seat, level as 3 | 4, rng);
  }
  return heuristicMove(s, seat, level, rng);
}

/** Does the AI remember to declare '원카드' right away? */
export const aiDeclares = (level: number, rng: () => number = Math.random) => rng() < DECLARE_RATE[clampLevel(level)];
/** Does the AI catch an opponent who forgot to declare? */
export const aiCatches = (level: number, rng: () => number = Math.random) => rng() < CATCH_RATE[clampLevel(level)];
