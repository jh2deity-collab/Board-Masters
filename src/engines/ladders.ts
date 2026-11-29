import type { BoardGameId, CardGameId, Difficulty, GameId } from '../types/game';
import {
  DEFAULT_RANK,
  FIRST_DAN,
  RANK_MAX,
  clampRank,
  difficultyToRank,
  rankLabel,
  rankTierName,
  rankToDifficulty,
} from './rankLadder.ts';
import { BADUK_TIER_DESC } from './badukRank.ts';
import { JANGGI_TIER_DESC } from './janggiRank.ts';
import { GOMOKU_TIER_DESC } from './gomokuRank.ts';
import {
  CHESS_DEFAULT_LEVEL,
  CHESS_EXPERT_LEVEL,
  CHESS_LEVEL_MAX,
  CHESS_TIER_DESC,
  chessLevelToDifficulty,
  chessRating,
  chessTierName,
  clampChessLevel,
  difficultyToChessLevel,
} from './chessRank.ts';

/** Everything the UI needs to show and pick a game's AI level. */
export interface LevelSpec {
  /** Name of the scale: 급수 or 레이팅. */
  unit: string;
  max: number;
  defaultValue: number;
  label: (v: number) => string;
  tier: (v: number) => string;
  tierDesc: (v: number) => string;
  /** First value of the upper band, and the captions of both bands. */
  split: number;
  bands: [string, string];
  /** Shown under the picker when the scale could be misread. */
  note?: string;
  clamp: (v: unknown) => number;
  toDifficulty: (v: number) => Difficulty;
  fromDifficulty: (d: Difficulty | undefined) => number;
}

const kyuDan = (desc: Record<string, string>): LevelSpec => ({
  unit: '급수',
  max: RANK_MAX,
  defaultValue: DEFAULT_RANK,
  label: rankLabel,
  tier: rankTierName,
  tierDesc: (v) => desc[rankTierName(v)],
  split: FIRST_DAN,
  bands: ['18급 – 1급', '1단 – 9단'],
  clamp: clampRank,
  toDifficulty: rankToDifficulty,
  fromDifficulty: difficultyToRank,
});

export const LEVELS: Record<BoardGameId, LevelSpec> = {
  gomoku: kyuDan(GOMOKU_TIER_DESC),
  janggi: kyuDan(JANGGI_TIER_DESC),
  baduk: kyuDan(BADUK_TIER_DESC),
  chess: {
    unit: '레이팅',
    max: CHESS_LEVEL_MAX,
    defaultValue: CHESS_DEFAULT_LEVEL,
    label: (v) => String(chessRating(v)),
    tier: chessTierName,
    tierDesc: (v) => CHESS_TIER_DESC[chessTierName(v)],
    split: CHESS_EXPERT_LEVEL,
    bands: ['400 – 1900', '2000 – 2400'],
    note: '이 엔진 기준의 체감 레이팅이며, FIDE·온라인 공식 레이팅이 아닙니다.',
    clamp: clampChessLevel,
    toDifficulty: chessLevelToDifficulty,
    fromDifficulty: difficultyToChessLevel,
  },
};

/* ------------------------------------------------------------------ */
/* Card games: a short 5-step ladder (Lv.1 입문 … Lv.5 전문가)         */
/* ------------------------------------------------------------------ */

const CARD_TIERS = ['입문', '초급', '중급', '고급', '전문가'] as const;

const cardLadder = (desc: Record<(typeof CARD_TIERS)[number], string>): LevelSpec => ({
  unit: '레벨',
  max: CARD_TIERS.length - 1,
  defaultValue: 2,
  label: (v) => `Lv.${v + 1}`,
  tier: (v) => CARD_TIERS[v] ?? CARD_TIERS[2],
  tierDesc: (v) => desc[CARD_TIERS[v] ?? CARD_TIERS[2]],
  split: 3,
  bands: ['Lv.1 – Lv.3', 'Lv.4 – Lv.5'],
  clamp: (v) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 2;
    return Math.min(CARD_TIERS.length - 1, Math.max(0, n));
  },
  toDifficulty: (v) => (v <= 1 ? 'easy' : v === 2 ? 'medium' : 'hard'),
  fromDifficulty: (d) => (d === 'easy' ? 0 : d === 'hard' ? 3 : 2),
});

/** Card games whose AI opponent has a selectable strength (블랙잭's dealer follows fixed rules). */
export const CARD_LEVELS: Partial<Record<CardGameId, LevelSpec>> = {
  gostop: cardLadder({
    입문: '손에 맞는 패부터 맞춰 내는 단계',
    초급: '광과 띠를 모으는 방향을 아는 수준',
    중급: '상대 족보를 견제하며 고·스톱을 판단하는 수준',
    고급: '바닥과 남은 패를 기억하며 뻑·쪽을 노리는 수준',
    전문가: '이 AI가 낼 수 있는 최대 강도',
  }),
  onecard: cardLadder({
    입문: '낼 수 있는 카드를 아무거나 내는 단계',
    초급: '공격 카드를 아껴 두었다가 반격하는 수준',
    중급: '무늬 바꾸기로 상대를 견제하는 수준',
    고급: '상대 손패 수를 보며 공격 타이밍을 잡는 수준',
    전문가: '이 AI가 낼 수 있는 최대 강도',
  }),
  holdem: cardLadder({
    입문: '좋은 패면 따라가고 나쁘면 접는 단계',
    초급: '핸드 강도에 맞춰 베팅하는 수준',
    중급: '팟 오즈와 포지션을 따지는 수준',
    고급: '블러프와 세미블러프를 섞는 수준',
    전문가: '이 AI가 낼 수 있는 최대 강도',
  }),
};

/** The level ladder for any game, or null when its opponent has no strength setting. */
export function levelSpecFor(id: GameId): LevelSpec | null {
  if (id in LEVELS) return LEVELS[id as BoardGameId];
  return CARD_LEVELS[id as CardGameId] ?? null;
}
