/*
 * Learns the card-sense weights of the 고스톱 AI by self-play.
 *
 * The card-sense policy (rollout.ts → senseChoose / senseFlip / senseGo) is a hand-weighted
 * evaluation. This script treats its weights as a parameter vector and improves it with the
 * cross-entropy method: sample candidate vectors, play each against the current baseline on
 * shared deals (seat-alternating, common random numbers), keep the elite and refit the sampling
 * distribution. Nothing here ships in the app; the result is written as JSON and reviewed before
 * it replaces SENSE.
 *
 * Usage: node scripts/gostop/sense-tune.ts <iterations> <population> <gamesPerCandidate> <seed> <out.json>
 */
import { writeFileSync } from 'node:fs';
import {
  type GsState,
  chooseFlip,
  collect,
  createGame,
  declareGo,
  declareStop,
  flipCard,
  mulberry32,
  playHand,
} from '../../src/cardgames/gostop/engine.ts';
import {
  type Sense,
  SENSE,
  fromState,
  senseChoose,
  senseFlip,
  senseGo,
  toHandAction,
} from '../../src/cardgames/gostop/rollout.ts';

/* ------------------------------------------------------------------ */
/* Parameter vector ↔ Sense                                             */
/* ------------------------------------------------------------------ */

type Key = 'deny' | 'gwang' | 'bird' | 'dan' | 'piBase' | 'piNear' | 'piBak' | 'steal' | 'shake' | 'bomb'
  | 'dumpRisk' | 'ppeokRisk' | 'setup' | 'safeDelay' | 'goTurns' | 'goOpp' | 'goOppLong' | 'goMax';

interface Spec {
  key: Key;
  idx?: number;
  lo: number;
  hi: number;
  int?: boolean;
}

/** Every tunable number, with the search bounds. Integers are rounded when read. */
const SPEC: Spec[] = [
  { key: 'deny', lo: 0, hi: 2 },
  { key: 'gwang', idx: 0, lo: 0, hi: 4 },
  { key: 'gwang', idx: 1, lo: 0, hi: 4 },
  { key: 'gwang', idx: 2, lo: 0, hi: 6 },
  { key: 'bird', idx: 0, lo: 0, hi: 2 },
  { key: 'bird', idx: 1, lo: 0, hi: 3 },
  { key: 'bird', idx: 2, lo: 0, hi: 6 },
  { key: 'dan', idx: 0, lo: 0, hi: 2 },
  { key: 'dan', idx: 1, lo: 0, hi: 3 },
  { key: 'dan', idx: 2, lo: 0, hi: 6 },
  { key: 'piBase', lo: 0, hi: 1 },
  { key: 'piNear', lo: 0, hi: 1.5 },
  { key: 'piBak', lo: 0, hi: 1 },
  { key: 'steal', lo: 0, hi: 2 },
  { key: 'shake', lo: 0, hi: 3 },
  { key: 'bomb', lo: 0, hi: 4 },
  { key: 'dumpRisk', lo: 0, hi: 2 },
  { key: 'ppeokRisk', lo: 0, hi: 2 },
  { key: 'setup', lo: 0, hi: 1.5 },
  { key: 'safeDelay', lo: 0, hi: 1 },
  { key: 'goTurns', lo: 1, hi: 6, int: true },
  { key: 'goOpp', lo: 0, hi: 5, int: true },
  { key: 'goOppLong', lo: 0, hi: 6, int: true },
  { key: 'goMax', lo: 1, hi: 4, int: true },
];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function toSense(v: number[]): Sense {
  const k: Sense = JSON.parse(JSON.stringify(SENSE));
  SPEC.forEach((s, i) => {
    let x = clamp(v[i], s.lo, s.hi);
    if (s.int) x = Math.round(x);
    if (s.idx === undefined) (k as unknown as Record<string, number>)[s.key] = x;
    else (k[s.key] as number[])[s.idx] = x;
  });
  return k;
}

/** The current SENSE weights as a parameter vector. */
function fromSense(k: Sense): number[] {
  return SPEC.map((s) => (s.idx === undefined ? (k as unknown as Record<string, number>)[s.key] : (k[s.key] as number[])[s.idx]));
}

/* ------------------------------------------------------------------ */
/* Self-play with card-sense on both sides                              */
/* ------------------------------------------------------------------ */

/** One whole game: ks[p] is the card-sense weight set of player p. */
export function playSense(start: GsState, ks: [Sense, Sense]): GsState {
  let s = start;
  for (let i = 0; i < 600 && s.phase !== 'over'; i++) {
    const k = ks[s.turn];
    if (s.phase === 'play') {
      s = playHand(s, toHandAction(senseChoose(fromState(s), k)));
    } else if (s.phase === 'flip') {
      s = flipCard(s);
    } else if (s.phase === 'chooseFlip') {
      const f = fromState({ ...s, phase: 'play' });
      s = chooseFlip(s, senseFlip(f, s.pending!.flip!, s.pending!.flipChoices, k));
    } else if (s.phase === 'collect') {
      s = collect(s);
    } else if (s.phase === 'goStop') {
      const turnsLeft = s.hands[s.turn].length + s.dummies[s.turn];
      const go = turnsLeft > 0 && s.pile.length > 0 && senseGo(fromState(s), k);
      s = go ? declareGo(s) : declareStop(s);
    }
  }
  return s;
}

/**
 * Win rate of `cand` against `base` over `games` deals (seat-alternating, shared deals).
 * Draws count half. Returns a number in [0, 1].
 */
export function winRate(cand: Sense, base: Sense, games: number, seedBase: number): number {
  let score = 0;
  for (let i = 0; i < games; i++) {
    const seat = (i % 2) as 0 | 1;
    const deal = createGame(mulberry32(seedBase + (i >> 1)), ((i >> 1) % 2) as 0 | 1);
    const ks: [Sense, Sense] = seat === 0 ? [cand, base] : [base, cand];
    const s = playSense(deal, ks);
    const r = s.result;
    if (!r || r.kind !== 'win') score += 0.5;
    else if (r.winner === seat) score += 1;
  }
  return score / games;
}

/* ------------------------------------------------------------------ */
/* Cross-entropy method                                                 */
/* ------------------------------------------------------------------ */

function gauss(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

function main() {
  const [, , itArg, popArg, gamesArg, seedArg, outArg] = process.argv;
  const iterations = Number(itArg ?? 20);
  const population = Number(popArg ?? 40);
  const games = Number(gamesArg ?? 400);
  const seed = Number(seedArg ?? 1);
  const out = outArg ?? 'sense-tuned.json';
  const rand = mulberry32(seed);
  const base = SENSE;
  const elite = Math.max(2, Math.round(population / 5));

  let mean = fromSense(base);
  const span = SPEC.map((s) => (s.hi - s.lo) * 0.2);
  let std = span.slice();
  let best = { v: mean, wr: 0.5 };
  const t0 = Date.now();

  for (let it = 0; it < iterations; it++) {
    const pop: { v: number[]; wr: number }[] = [];
    for (let c = 0; c < population; c++) {
      const v = mean.map((m, i) => clamp(m + std[i] * gauss(rand), SPEC[i].lo, SPEC[i].hi));
      // Common deals for every candidate in this iteration (variance reduction)
      const wr = winRate(toSense(v), base, games, 1_000_000 + it * 10_000);
      pop.push({ v, wr });
    }
    pop.sort((a, b) => b.wr - a.wr);
    const top = pop.slice(0, elite);
    mean = mean.map((_, i) => top.reduce((acc, t) => acc + t.v[i], 0) / elite);
    std = std.map((_, i) => {
      const sd = Math.sqrt(top.reduce((acc, t) => acc + (t.v[i] - mean[i]) ** 2, 0) / elite);
      return Math.max(sd, span[i] * 0.02); // keep exploring a little
    });
    if (top[0].wr > best.wr) best = { v: top[0].v, wr: top[0].wr };
    console.log(
      JSON.stringify({ iter: it, bestWinRateThisIter: +top[0].wr.toFixed(3), bestEver: +best.wr.toFixed(3), sec: Math.round((Date.now() - t0) / 1000) }),
    );
  }

  const tuned = toSense(best.v);
  const result = {
    note: 'Learned card-sense weights (cross-entropy self-play). Validate on held-out deals before use.',
    trainWinRateVsBaseline: +best.wr.toFixed(4),
    sense: tuned,
    baseline: SENSE,
  };
  writeFileSync(out, JSON.stringify(result, null, 2));
  console.log('wrote', out);
}

// Run only when executed directly (not when imported by the match tools).
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('sense-tune.ts')) main();
