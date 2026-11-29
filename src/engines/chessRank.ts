import type { Difficulty } from '../types/game';
import { lerp } from './rankLadder.ts';

/**
 * Chess strength on a rating-style scale: 21 steps, 400 … 2400 in 100s.
 * Index 0 = 400, 8 = 1200 (default), 20 = 2400.
 * These are this engine's approximate playing levels, not FIDE or online ratings.
 */
export const CHESS_LEVEL_MAX = 20;
export const CHESS_DEFAULT_LEVEL = 8;
export const CHESS_EXPERT_LEVEL = 16; // 2000

export const clampChessLevel = (n: unknown): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : CHESS_DEFAULT_LEVEL;
  return Math.min(CHESS_LEVEL_MAX, Math.max(0, v));
};

export const chessRating = (level: number) => 400 + level * 100;

export type ChessTierName = '입문' | '초보' | '중급' | '상급' | '전문가' | '마스터';

export function chessTierName(level: number): ChessTierName {
  const r = chessRating(level);
  if (r < 800) return '입문';
  if (r < 1200) return '초보';
  if (r < 1600) return '중급';
  if (r < 2000) return '상급';
  if (r < 2200) return '전문가';
  return '마스터';
}

export const CHESS_TIER_DESC: Record<ChessTierName, string> = {
  입문: '기물 움직임과 체크를 익히는 단계',
  초보: '기물을 공짜로 내주지 않으려 애쓰는 수준',
  중급: '포크·핀 같은 기본 전술을 쓰는 수준',
  상급: '전술을 몇 수 앞까지 계산하는 수준',
  전문가: '작은 실수도 놓치지 않는 정확한 수읽기',
  마스터: '이 엔진이 낼 수 있는 최대 강도',
};

export function chessLevelToDifficulty(level: number): Difficulty {
  if (level <= 5) return 'easy'; // ≤ 900
  if (level <= 12) return 'medium'; // ≤ 1600
  return 'hard';
}

export function difficultyToChessLevel(d: Difficulty | undefined): number {
  if (d === 'easy') return 4; // 800
  if (d === 'hard') return 14; // 1800
  return CHESS_DEFAULT_LEVEL; // 1200
}

export interface ChessAIProfile {
  /** Maximum search depth in plies (iterative deepening stops here or at `timeMs`). */
  depth: number;
  quiescence: boolean;
  /** Random ± error on each root evaluation, in centipawns. */
  noise: number;
  /** Chance of a random legal move. */
  blunder: number;
  pool: number;
  tolerance: number;
  timeMs: number;
}

/**
 * Per-level search settings. Lower levels are limited mainly by depth, root noise and
 * occasional random moves; the top levels search as deep as the time budget allows.
 */
//                 400  500  600  700  800  900 1000 1100 1200 1300 1400 1500 1600 1700 1800 1900 2000 2100 2200 2300 2400
const DEPTH =    [   1,   1,   1,   1,   2,   2,   2,   2,   3,   3,   3,   3,   4,   4,   4,   5,   5,   6,   7,   8,  64];
const NOISE =    [ 260, 230, 200, 170, 150, 130, 110,  95,  80,  70,  60,  50,  40,  32,  25,  18,  12,   6,   0,   0,   0];
const BLUNDER =  [0.30,0.26,0.22,0.18,0.15,0.12,0.10,0.08,0.06,0.05,0.04,0.03,0.02,0.01,   0,   0,   0,   0,   0,   0,   0];
const TIME_MS =  [ 150, 150, 150, 150, 200, 200, 250, 250, 300, 300, 350, 350, 400, 450, 500, 600, 700, 800, 1000, 1200, 1400];

export function chessAIProfile(level: number): ChessAIProfile {
  const i = clampChessLevel(level);
  return {
    depth: DEPTH[i],
    quiescence: i >= 4,
    noise: NOISE[i],
    blunder: BLUNDER[i],
    pool: Math.max(1, Math.round(lerp(5, 1, i / 18))),
    tolerance: Math.round(lerp(160, 0, i / 18)),
    timeMs: TIME_MS[i],
  };
}
