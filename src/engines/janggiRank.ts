import { FIRST_DAN, type RankTierName, clampRank, lerp } from './rankLadder.ts';

/** What each tier means on the Janggi board. */
export const JANGGI_TIER_DESC: Record<RankTierName, string> = {
  입문: '기물의 행마와 장군을 익히는 단계',
  초급: '기물을 함부로 내주지 않고 맞바꿈을 아는 수준',
  중급: '두세 수 앞의 공격과 수비를 읽는 수준',
  유단자: '차·포 연계와 궁성 공방을 깊이 읽는 수준',
  고단자: '작은 이득도 놓치지 않는 정밀한 수읽기',
  최고수: '이 엔진이 낼 수 있는 최대 강도',
};

export interface JanggiAIProfile {
  /** Maximum plies searched by iterative deepening (including the AI's own move). */
  depth: number;
  /** Root moves examined. */
  breadth: number;
  /** Quiet (non-capturing) replies examined at each inner node; captures are always searched. */
  innerBreadth: number;
  /** Thinking budget per move, in ms (hard deadline). */
  timeMs: number;
  /** Random ± error added to each root evaluation (piece-value units; 차 = 1300). */
  noise: number;
  /** Chance of an unconsidered (random legal) move. */
  blunder: number;
  /** How many top moves may be sampled, and how far below the best they may score. */
  pool: number;
  tolerance: number;
  /** Max plies of capture-only search at the horizon (0 = none: blind to recaptures). */
  quiesce: number;
}

//                     1단  2단  3단  4단   5단   6단  7단   8단   9단
const DAN_TIME_MS = [600, 700, 800, 900, 1000, 1100, 900, 1150, 1400];

export function janggiAIProfile(rank: number): JanggiAIProfile {
  const r = clampRank(rank);
  const kyu = Math.min(1, r / (FIRST_DAN - 1));
  return {
    // 18–13급: 1 ply · 12–7급: 2 · 6–1급: 3 · 1–2단: 4 · 3–4단: 5 · 5–6단: 6 · 7단+: as deep as time allows
    depth: r <= 5 ? 1 : r <= 11 ? 2 : r < FIRST_DAN ? 3 : r <= 19 ? 4 : r <= 21 ? 5 : r <= 23 ? 6 : 32,
    breadth: r < FIRST_DAN ? Math.round(lerp(10, 30, kyu)) : 200,
    innerBreadth: r < FIRST_DAN ? Math.round(lerp(6, 20, kyu)) : r <= 21 ? 30 : 999,
    // 급: short fixed-depth searches · 단: larger budgets; 7–9단 are limited by time alone.
    timeMs: r < FIRST_DAN ? Math.round(lerp(150, 600, r / (FIRST_DAN - 1))) : DAN_TIME_MS[r - FIRST_DAN],
    noise: lerp(260, 0, r / 22),
    blunder: r < FIRST_DAN ? lerp(0.3, 0.03, kyu) : 0,
    pool: Math.max(1, Math.round(lerp(6, 1, r / 20))),
    tolerance: lerp(250, 0, r / 22),
    quiesce: r <= 2 ? 0 : r <= 8 ? 1 : r <= 13 ? 3 : r < FIRST_DAN ? 5 : 10,
  };
}
