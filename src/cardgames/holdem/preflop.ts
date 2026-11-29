/*
 * Preflop hand-strength chart: heads-up all-in equity (‰) of each of the 169 starting hands
 * against a random hand (generated offline with this engine's evaluator, 40,000 deals per hand).
 * Index = hi × 13 + lo with 0 = A … 12 = 2. Above the diagonal (row < col) = suited, below = offsuit.
 */
import { rankOf, suitOf, type Card } from './cards.ts';

// prettier-ignore
const EQUITY: readonly number[] = [
  853, 673, 659, 651, 646, 625, 623, 609, 599, 599, 593, 583, 569,
  650, 823, 634, 629, 618, 597, 589, 578, 564, 560, 548, 538, 535,
  644, 614, 801, 607, 597, 577, 560, 547, 538, 526, 519, 507, 503,
  632, 607, 579, 777, 576, 555, 538, 525, 506, 497, 493, 479, 474,
  626, 596, 574, 550, 753, 541, 524, 507, 487, 471, 466, 454, 449,
  604, 576, 553, 529, 518, 719, 507, 491, 473, 452, 437, 436, 425,
  596, 563, 536, 510, 495, 478, 690, 474, 461, 448, 427, 408, 403,
  588, 551, 520, 495, 479, 462, 450, 658, 457, 437, 417, 394, 385,
  578, 541, 510, 477, 460, 449, 430, 421, 631, 426, 417, 395, 379,
  582, 535, 500, 473, 441, 425, 415, 404, 397, 601, 411, 397, 378,
  565, 523, 490, 467, 432, 406, 391, 379, 377, 384, 572, 387, 370,
  555, 513, 486, 452, 430, 402, 377, 363, 361, 362, 356, 536, 357,
  548, 507, 471, 443, 418, 391, 369, 342, 340, 339, 333, 324, 503,
];

export function classIndex(a: Card, b: Card): number {
  const ia = 14 - rankOf(a);
  const ib = 14 - rankOf(b);
  if (ia === ib) return ia * 13 + ia;
  const hi = Math.min(ia, ib);
  const lo = Math.max(ia, ib);
  return suitOf(a) === suitOf(b) ? hi * 13 + lo : lo * 13 + hi;
}

/** Heads-up equity (0–1) of a starting hand against a random hand. */
export const preflopEquity = (a: Card, b: Card): number => EQUITY[classIndex(a, b)] / 1000;

/*
 * Percentile of each class: the fraction of all 1,326 starting combos that are at least as strong.
 * 0.02 ≈ top 2 % (AA, KK…), 1.0 = the weakest hand.
 */
const PCT: number[] = (() => {
  const combos = (i: number) => {
    const r = Math.floor(i / 13);
    const c = i % 13;
    return r === c ? 6 : r < c ? 4 : 12;
  };
  const order = EQUITY.map((e, i) => ({ e, i })).sort((x, y) => y.e - x.e);
  const pct = new Array<number>(169);
  let acc = 0;
  for (const { i } of order) {
    acc += combos(i);
    pct[i] = acc / 1326;
  }
  return pct;
})();

export const preflopPercentile = (a: Card, b: Card): number => PCT[classIndex(a, b)];

const NAMES = 'AKQJT98765432';
/** 'AKs', 'T9o', '77' */
export function className(a: Card, b: Card): string {
  const i = classIndex(a, b);
  const r = Math.floor(i / 13);
  const c = i % 13;
  if (r === c) return NAMES[r] + NAMES[r];
  return r < c ? NAMES[r] + NAMES[c] + 's' : NAMES[c] + NAMES[r] + 'o';
}
