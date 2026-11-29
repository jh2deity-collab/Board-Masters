import { FIRST_DAN, RANK_MAX, type RankTierName, clampRank, lerp } from './rankLadder.ts';

/** What each tier means on the Go board. */
export const BADUK_TIER_DESC: Record<RankTierName, string> = {
  입문: '돌을 따내고 살리는 기본기를 익히는 단계',
  초급: '단수와 연결을 알고 실수가 줄어든 수준',
  중급: '포석과 전투, 집 계산을 고루 갖춘 수준',
  유단자: '돌의 안전을 살피며 집을 정확히 셈하는 수준',
  고단자: '실수가 거의 없고 집 차이를 끝까지 노리는 수준',
  최고수: '이 엔진이 낼 수 있는 최대 강도',
};

export interface BadukAIProfile {
  /** Chance of playing a careless move instead of a considered one. */
  blunder: number;
  /** How many of the best candidates may be sampled. */
  pool: number;
  /** Candidates must score within this margin of the best to be sampled. */
  tolerance: number;
  /** Weight of the territory delta (0 = ignores territory). */
  territoryWeight: number;
  /** Weight of the safety look-ahead (own groups left in atari). 0 = off. */
  safety: number;
  /** 단 only: how many top candidates are verified against the opponent's best replies. */
  readDepth: number;
  /** 단 only: how many of the opponent's best replies are read for each candidate. */
  replyWidth: number;
  /** Tactical reading budget (nodes per ladder/capture query). 0 = no reading. */
  tactics: number;
  /** Time budget for the search in milliseconds. */
  timeMs: number;
  /** Scale of the shape/tactical heuristics relative to the territory evaluation. */
  heuristicWeight: number;
  /** Monte-Carlo playouts per move for the ownership (dead-stone) estimate. 0 = off. */
  playouts: number;
  /** Bonus per step for answering close to the opponent's last move (weak players follow locally). */
  localWeight: number;
}

export function badukAIProfile(rank: number): BadukAIProfile {
  const r = clampRank(rank);
  // Every factor is spread over the whole ladder so each step adds a little strength:
  // kyu ranks keep some carelessness and choice; dan ranks become exact and read deeper.
  const t = r / RANK_MAX;
  return {
    blunder: r < FIRST_DAN ? lerp(0.4, 0.08, r / 17) : lerp(0.05, 0, (r - FIRST_DAN) / 8),
    pool: Math.max(1, Math.round(lerp(12, 1, t))),
    tolerance: lerp(110, 0, t),
    territoryWeight: lerp(0, 18, t),
    safety: r < 6 ? 0 : lerp(0.3, 1.6, (r - 6) / 20),
    readDepth: r < FIRST_DAN ? 0 : Math.round(lerp(3, 14, (r - FIRST_DAN) / 8)),
    replyWidth: r < FIRST_DAN ? 0 : Math.round(lerp(2, 5, (r - FIRST_DAN) / 8)),
    tactics: r < 4 ? 0 : Math.round(lerp(30, 300, (r - 4) / 22)),
    heuristicWeight: r < FIRST_DAN ? 1 : 2.4,
    localWeight: r < FIRST_DAN ? 9 : 0,
    playouts: r < FIRST_DAN ? 0 : Math.round(lerp(40, 300, (r - FIRST_DAN) / 8)),
    timeMs: r < FIRST_DAN ? 400 : Math.round(lerp(450, 900, (r - FIRST_DAN) / 8)),
  };
}
