import { FIRST_DAN, RANK_MAX, type RankTierName, clampRank, lerp } from './rankLadder.ts';

/** What each tier means on the Gomoku board. */
export const GOMOKU_TIER_DESC: Record<RankTierName, string> = {
  입문: '다섯 줄을 만드는 감각을 익히는 단계',
  초급: '열린 삼과 사를 알아보고 막는 수준',
  중급: '사삼·삼삼 같은 쌍방 공격을 노리는 수준',
  유단자: '공격과 수비를 동시에 짜는 수준',
  고단자: '몇 수 앞의 승부수를 미리 읽는 수준',
  최고수: '이 엔진이 낼 수 있는 최대 강도',
};

export interface GomokuAIProfile {
  /** Chance of overlooking the player's five-in-a-row threat. */
  missBlock: number;
  /** Chance of a careless move from the wider candidate list. */
  blunder: number;
  /** Max plies of the iterative-deepening search, AI move included (0 = shape heuristics only). */
  depth: number;
  /** Candidates examined per node. */
  breadth: number;
  /** How many top moves may be sampled. */
  pool: number;
  /** Thinking budget per move, in ms. */
  timeMs: number;
  /** Restrict replies to real defences when the player threatens an open four. */
  threatAware: boolean;
  /** Max fours in the AI's own VCF (victory by continuous fours) search; 0 = off. */
  vcfDepth: number;
  /** Max threats (fours / open threes) in the AI's own VCT search; 0 = off. */
  vctDepth: number;
  /** Avoid moves that leave the player a VCF. */
  defendVcf: boolean;
  /** Avoid moves that leave the player a VCT. */
  defendVct: boolean;
}

export function gomokuAIProfile(rank: number): GomokuAIProfile {
  const r = clampRank(rank);
  const t = r / RANK_MAX;
  const dan = r >= FIRST_DAN;
  return {
    missBlock: r < 6 ? lerp(0.4, 0.05, r / 5) : 0,
    blunder: r < FIRST_DAN ? lerp(0.25, 0.02, r / 17) : 0,
    depth: r <= 3 ? 0 : r <= 7 ? 1 : r <= 11 ? 2 : r <= 15 ? 3 : dan ? 6 + Math.floor((r - FIRST_DAN) / 2) : 4,
    breadth: Math.round(lerp(6, 12, t)),
    pool: Math.max(1, Math.round(lerp(5, 1, t))),
    timeMs: Math.round(lerp(150, 1200, t)),
    threatAware: r >= 4,
    vcfDepth: r < 6 ? 0 : r < 12 ? r - 3 : dan ? 16 : 10,
    vctDepth: r < 14 ? 0 : dan ? 3 + Math.floor((r - FIRST_DAN) / 2) : 2,
    defendVcf: r >= 10,
    defendVct: dan,
  };
}
