/*
 * Hand evaluator: best five of 5–7 cards.
 * score() returns one comparable number: category × 16⁵ + up to five tie-break ranks in base 16.
 * Equal scores are exact ties (split pot); suits never break ties.
 */
import { rankOf, rankText, suitOf, type Card } from './cards.ts';

export const Cat = {
  High: 0,
  Pair: 1,
  TwoPair: 2,
  Trips: 3,
  Straight: 4,
  Flush: 5,
  FullHouse: 6,
  Quads: 7,
  StraightFlush: 8,
} as const;
export type Cat = (typeof Cat)[keyof typeof Cat];

const B5 = 1048576; // 16^5
const B4 = 65536;
const B3 = 4096;
const B2 = 256;
const B1 = 16;

const rc = new Int8Array(15);
const sc = new Int8Array(4);
const sm = new Int32Array(4);

/** Highest straight in a rank bitmask (bit r = rank r present), 0 if none. Handles the A-2-3-4-5 wheel. */
export function straightHigh(mask: number): number {
  if (mask & (1 << 14)) mask |= 1 << 1;
  for (let h = 14; h >= 5; h--) {
    if (((mask >> (h - 4)) & 31) === 31) return h;
  }
  return 0;
}

/** The top n ranks of a mask packed as base-16 digits (highest first, zero-filled). Allocation-free. */
function packTop(mask: number, n: number): number {
  let v = 0;
  let k = 0;
  for (let r = 14; r >= 2 && k < n; r--)
    if (mask & (1 << r)) {
      v = v * 16 + r;
      k++;
    }
  for (; k < n; k++) v *= 16;
  return v;
}

/** Score the best 5-card hand among the given 5–7 cards. Higher is better; equal means a split. */
export function score(cards: ArrayLike<number>): number {
  rc.fill(0);
  sc.fill(0);
  sm.fill(0);
  let all = 0;
  const n = cards.length;
  for (let i = 0; i < n; i++) {
    const c = cards[i];
    const r = (c >> 2) + 2;
    const s = c & 3;
    rc[r]++;
    sc[s]++;
    sm[s] |= 1 << r;
    all |= 1 << r;
  }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (sc[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const sf = straightHigh(sm[flushSuit]);
    if (sf) return Cat.StraightFlush * B5 + sf * B4;
  }

  let quad = 0;
  let trip1 = 0;
  let trip2 = 0;
  let pair1 = 0;
  let pair2 = 0;
  for (let r = 14; r >= 2; r--) {
    const k = rc[r];
    if (k === 4) {
      if (!quad) quad = r;
    } else if (k === 3) {
      if (!trip1) trip1 = r;
      else if (!trip2) trip2 = r;
    } else if (k === 2) {
      if (!pair1) pair1 = r;
      else if (!pair2) pair2 = r;
    }
  }

  if (quad) {
    return Cat.Quads * B5 + quad * B4 + packTop(all & ~(1 << quad), 1) * B3;
  }
  if (trip1 && (trip2 || pair1)) {
    return Cat.FullHouse * B5 + trip1 * B4 + Math.max(trip2, pair1) * B3;
  }
  if (flushSuit >= 0) {
    return Cat.Flush * B5 + packTop(sm[flushSuit], 5);
  }
  const st = straightHigh(all);
  if (st) return Cat.Straight * B5 + st * B4;
  if (trip1) {
    return Cat.Trips * B5 + trip1 * B4 + packTop(all & ~(1 << trip1), 2) * B2;
  }
  if (pair1 && pair2) {
    return Cat.TwoPair * B5 + pair1 * B4 + pair2 * B3 + packTop(all & ~(1 << pair1) & ~(1 << pair2), 1) * B2;
  }
  if (pair1) {
    return Cat.Pair * B5 + pair1 * B4 + packTop(all & ~(1 << pair1), 3) * B1;
  }
  return packTop(all, 5);
}

export const categoryOf = (s: number): Cat => Math.floor(s / B5) as Cat;
const digit = (s: number, i: number) => Math.floor(s / 16 ** (4 - i)) % 16;

export const CATEGORY_NAME: readonly string[] = [
  '하이카드',
  '원페어',
  '투페어',
  '트리플',
  '스트레이트',
  '플러시',
  '풀하우스',
  '포카드',
  '스트레이트 플러시',
];

/** Korean hand name, e.g. '로열 플러시', '투페어'. */
export function handName(s: number): string {
  const c = categoryOf(s);
  if (c === Cat.StraightFlush && digit(s, 0) === 14) return '로열 플러시';
  return CATEGORY_NAME[c];
}

/** Hand name with its key ranks, e.g. '투페어 · K·7', '스트레이트 · 5 하이'. */
export function handDetail(s: number): string {
  const c = categoryOf(s);
  const d0 = rankText(digit(s, 0));
  const d1 = rankText(digit(s, 1));
  switch (c) {
    case Cat.StraightFlush:
      return digit(s, 0) === 14 ? '로열 플러시' : `스트레이트 플러시 · ${d0} 하이`;
    case Cat.Quads:
      return `포카드 · ${d0}`;
    case Cat.FullHouse:
      return `풀하우스 · ${d0} 풀 ${d1}`;
    case Cat.Flush:
      return `플러시 · ${d0} 하이`;
    case Cat.Straight:
      return `스트레이트 · ${d0} 하이`;
    case Cat.Trips:
      return `트리플 · ${d0}`;
    case Cat.TwoPair:
      return `투페어 · ${d0}·${d1}`;
    case Cat.Pair:
      return `원페어 · ${d0}`;
    default:
      return `하이카드 · ${d0}`;
  }
}

/** The five cards that make the best hand (for highlighting at showdown), in display order. */
export function bestFive(cards: readonly Card[]): { score: number; five: Card[] } {
  let best = -1;
  let five: Card[] = cards.slice(0, 5);
  const n = cards.length;
  if (n <= 5) best = score(cards);
  else {
    const pick: Card[] = [0, 0, 0, 0, 0];
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let d = c + 1; d < n; d++)
            for (let e = d + 1; e < n; e++) {
              pick[0] = cards[a];
              pick[1] = cards[b];
              pick[2] = cards[c];
              pick[3] = cards[d];
              pick[4] = cards[e];
              const s = score(pick);
              if (s > best) {
                best = s;
                five = pick.slice();
              }
            }
  }
  // Display order: grouped ranks first (count desc), then rank desc; a wheel shows the ace last.
  const cnt = new Map<number, number>();
  for (const c of five) cnt.set(rankOf(c), (cnt.get(rankOf(c)) ?? 0) + 1);
  const cat = categoryOf(best);
  const wheel = (cat === Cat.Straight || cat === Cat.StraightFlush) && digit(best, 0) === 5;
  const rv = (c: Card) => (wheel && rankOf(c) === 14 ? 1 : rankOf(c));
  five.sort((x, y) => cnt.get(rankOf(y))! - cnt.get(rankOf(x))! || rv(y) - rv(x) || suitOf(x) - suitOf(y));
  return { score: best, five };
}
