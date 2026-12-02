/*
 * Held-out validation of tuned card-sense weights.
 *
 * Plays fresh deals (seeds never used for tuning) and reports win rates with 95% intervals:
 *   - tuned card-sense vs the current card-sense baseline (SENSE)
 *   - tuned card-sense vs the shipped 전문가 level (Lv.5, determinized Monte Carlo search)
 *
 * Usage: node scripts/gostop/validate-sense.ts <tuned.json> <games> [seedBase]
 */
import { readFileSync } from 'node:fs';
import { createGame, mulberry32, type GsState, chooseFlip, collect, declareGo, declareStop, flipCard, playHand } from '../../src/cardgames/gostop/engine.ts';
import { SENSE, fromState, senseChoose, senseFlip, senseGo, toHandAction, type Sense } from '../../src/cardgames/gostop/rollout.ts';
import { SEARCH, aiChooseAction, aiChooseFlip, aiGoStop } from '../../src/cardgames/gostop/ai.ts';
import { playSense, winRate } from './sense-tune.ts';

type Side = { kind: 'sense'; k: Sense } | { kind: 'mc'; level: number };

function chooseWith(side: Side, s: GsState, rand: () => number) {
  if (side.kind === 'mc') return aiChooseAction(s, side.level, rand);
  return toHandAction(senseChoose(fromState(s), side.k));
}

/** A whole game where each seat plays with its own policy. */
function play(start: GsState, sides: [Side, Side], rand: () => number): GsState {
  let s = start;
  for (let i = 0; i < 600 && s.phase !== 'over'; i++) {
    const side = sides[s.turn];
    if (s.phase === 'play') s = playHand(s, chooseWith(side, s, rand));
    else if (s.phase === 'flip') s = flipCard(s);
    else if (s.phase === 'chooseFlip') {
      const pick =
        side.kind === 'mc'
          ? aiChooseFlip(s, side.level, rand)
          : senseFlip(fromState({ ...s, phase: 'play' }), s.pending!.flip!, s.pending!.flipChoices, side.k);
      s = chooseFlip(s, pick);
    } else if (s.phase === 'collect') s = collect(s);
    else if (s.phase === 'goStop') {
      const go =
        side.kind === 'mc' ? aiGoStop(s, side.level, rand) === 'go' : s.hands[s.turn].length + s.dummies[s.turn] > 0 && s.pile.length > 0 && senseGo(fromState(s), side.k);
      s = go ? declareGo(s) : declareStop(s);
    }
  }
  return s;
}

/** Win rate of side A (seat-alternating, shared deals); draws count half, with a 95% interval. */
function matchup(a: Side, b: Side, games: number, seedBase: number) {
  const outcomes: number[] = [];
  for (let i = 0; i < games; i++) {
    const seat = (i % 2) as 0 | 1;
    const deal = createGame(mulberry32(seedBase + (i >> 1)), ((i >> 1) % 2) as 0 | 1);
    const sides: [Side, Side] = seat === 0 ? [a, b] : [b, a];
    const s = play(deal, sides, mulberry32(seedBase * 3 + i + 1));
    const r = s.result;
    outcomes.push(!r || r.kind !== 'win' ? 0.5 : r.winner === seat ? 1 : 0);
  }
  const m = outcomes.reduce((x, y) => x + y, 0) / games;
  const v = outcomes.reduce((x, y) => x + (y - m) ** 2, 0) / (games - 1);
  const half = 1.96 * Math.sqrt(v / games);
  return { winRate: +m.toFixed(4), ci95: [+(m - half).toFixed(4), +(m + half).toFixed(4)], games };
}

function main() {
  const [, , tunedPath, gamesArg, seedArg] = process.argv;
  const tuned: Sense = JSON.parse(readFileSync(tunedPath, 'utf8')).sense;
  // Lv.5 is time-budgeted in the app; here it runs on fixed determinization counts (reproducible,
  // same counts as the earlier harness measurements).
  SEARCH.fixed = true;
  SEARCH.play.maxDets = 120;
  SEARCH.goFull.maxDets = 60;
  SEARCH.flip.maxDets = 30;
  const games = Number(gamesArg ?? 4000);
  const seed = Number(seedArg ?? 9_000_000);
  const result = {
    tunedVsBaseline: matchup({ kind: 'sense', k: tuned }, { kind: 'sense', k: SENSE }, games, seed),
    tunedVsLv5: matchup({ kind: 'sense', k: tuned }, { kind: 'mc', level: 4 }, games, seed + 500_000),
    baselineVsLv5: matchup({ kind: 'sense', k: SENSE }, { kind: 'mc', level: 4 }, games, seed + 500_000),
  };
  console.log(JSON.stringify(result, null, 2));
  void winRate; void playSense; // exported helpers are used by the tuner
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('validate-sense.ts')) main();
