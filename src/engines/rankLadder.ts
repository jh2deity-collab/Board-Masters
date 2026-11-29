import type { Difficulty } from '../types/game';

/**
 * Shared 18급–9단 strength ladder (27 steps) used by ranked games (바둑, 장기).
 *   0  = 18급 (weakest) … 17 = 1급
 *   18 = 1단            … 26 = 9단 (strongest)
 *
 * Ranks describe strength relative to each engine's own range; they are not
 * calibrated against human players.
 */
export const RANK_MIN = 0;
export const RANK_MAX = 26;
export const FIRST_DAN = 18;
export const DEFAULT_RANK = 9; // 9급

export function clampRank(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : DEFAULT_RANK;
  return Math.min(RANK_MAX, Math.max(RANK_MIN, v));
}

export function rankLabel(rank: number): string {
  return rank < FIRST_DAN ? `${18 - rank}급` : `${rank - FIRST_DAN + 1}단`;
}

export type RankTierName = '입문' | '초급' | '중급' | '유단자' | '고단자' | '최고수';

export function rankTierName(rank: number): RankTierName {
  if (rank <= 5) return '입문';
  if (rank <= 11) return '초급';
  if (rank <= 17) return '중급';
  if (rank <= 20) return '유단자';
  if (rank <= 23) return '고단자';
  return '최고수';
}

/** Coarse bucket kept for shared stats/history code. */
export function rankToDifficulty(rank: number): Difficulty {
  if (rank <= 8) return 'easy'; // 18–10급
  if (rank < FIRST_DAN) return 'medium'; // 9–1급
  return 'hard'; // 단
}

/** Ranks for saves made before the ladder existed. */
export function difficultyToRank(d: Difficulty | undefined): number {
  if (d === 'easy') return 4; // 14급
  if (d === 'hard') return FIRST_DAN; // 1단
  return DEFAULT_RANK; // 9급
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
