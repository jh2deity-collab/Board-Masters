export type BoardGameId = 'gomoku' | 'chess' | 'janggi' | 'baduk';
export type CardGameId = 'gostop' | 'blackjack' | 'onecard' | 'holdem';
export type GameId = BoardGameId | CardGameId;

export const BOARD_GAME_IDS: readonly BoardGameId[] = ['gomoku', 'chess', 'janggi', 'baduk'];
export const CARD_GAME_IDS: readonly CardGameId[] = ['gostop', 'blackjack', 'onecard', 'holdem'];
export const ALL_GAME_IDS: readonly GameId[] = [...BOARD_GAME_IDS, ...CARD_GAME_IDS];
export const isCardGame = (id: GameId): id is CardGameId =>
  (CARD_GAME_IDS as readonly string[]).includes(id);

export type Difficulty = 'easy' | 'medium' | 'hard';

export type MatchOutcome = 'win' | 'loss' | 'draw';

export interface GameMeta {
  id: GameId;
  name: string;
  englishName: string;
  tagline: string;
  boardLabel: string;
  category: 'board' | 'card';
  accent: 'cyan' | 'violet' | 'amber' | 'emerald' | 'rose';
  playerLabel: string;
  aiLabel: string;
}

export const GAME_CATALOG: Record<GameId, GameMeta> = {
  gomoku: {
    id: 'gomoku',
    category: 'board',
    name: '오목',
    englishName: 'GOMOKU',
    tagline: '15×15 바둑판 위에서 5목의 수읽기를 겨루는 스피드 전략전',
    boardLabel: '15×15 Grid',
    accent: 'cyan',
    playerLabel: '흑돌 (선공)',
    aiLabel: '백돌 (AI)',
  },
  chess: {
    id: 'chess',
    category: 'board',
    name: '체스',
    englishName: 'CHESS',
    tagline: '캐슬링·앙파상·프로모션까지 완벽 구현된 정통 8×8 왕국 대전',
    boardLabel: '8×8 Board',
    accent: 'violet',
    playerLabel: '백 (White)',
    aiLabel: '흑 (AI)',
  },
  janggi: {
    id: 'janggi',
    category: 'board',
    name: '장기',
    englishName: 'JANGGI',
    tagline: '궁성 대각선·포 다리·마/상 멱 규칙과 차림 선택까지 구현한 한국 장기',
    boardLabel: '10×9 Palace',
    accent: 'amber',
    playerLabel: '초 楚 (선공)',
    aiLabel: '한 漢 (AI)',
  },
  baduk: {
    id: 'baduk',
    category: 'board',
    name: '바둑',
    englishName: 'BADUK / GO',
    tagline: '활로·따내기·패(Ko) 규칙과 자동 계가까지 지원하는 정통 바둑',
    boardLabel: '19×19 정식판',
    accent: 'emerald',
    playerLabel: '흑 (선수)',
    aiLabel: '백 (AI · 덤 6.5)',
  },
  gostop: {
    id: 'gostop',
    category: 'card',
    name: '고스톱',
    englishName: 'GO-STOP',
    tagline: '화투 48장으로 AI와 1:1로 치는 맞고. 광·띠·열끗·피를 모아 고 혹은 스톱',
    boardLabel: '화투 48장 · 맞고',
    accent: 'rose',
    playerLabel: '나',
    aiLabel: 'AI',
  },
  blackjack: {
    id: 'blackjack',
    category: 'card',
    name: '블랙잭',
    englishName: 'BLACKJACK',
    tagline: '딜러보다 21에 가깝게. 히트·스탠드·더블다운·스플릿까지 정식 규칙',
    boardLabel: '6덱 슈 · 칩 게임',
    accent: 'emerald',
    playerLabel: '나',
    aiLabel: '딜러',
  },
  onecard: {
    id: 'onecard',
    category: 'card',
    name: '원카드',
    englishName: 'ONE CARD',
    tagline: '같은 무늬나 숫자로 손패를 먼저 비우는 승부. 공격 카드와 특수 카드 포함',
    boardLabel: '트럼프 54장',
    accent: 'violet',
    playerLabel: '나',
    aiLabel: 'AI',
  },
  holdem: {
    id: 'holdem',
    category: 'card',
    name: '텍사스 홀덤',
    englishName: "TEXAS HOLD'EM",
    tagline: 'AI와 1:1 헤즈업 노리밋 홀덤. 블라인드부터 쇼다운까지 칩으로 겨루기',
    boardLabel: '헤즈업 · 칩 게임',
    accent: 'amber',
    playerLabel: '나',
    aiLabel: 'AI',
  },
};

export const DIFFICULTY_META: Record<
  Difficulty,
  { label: string; badge: string; desc: string }
> = {
  easy: {
    label: '입문',
    badge: 'LV.1',
    desc: '가볍게 즐기는 친절한 AI',
  },
  medium: {
    label: '중급',
    badge: 'LV.2',
    desc: '전술과 방어를 갖춘 균형형 AI',
  },
  hard: {
    label: '고수',
    badge: 'LV.3',
    desc: '깊은 수읽기로 압박하는 마스터 AI',
  },
};

export interface GameStats {
  wins: number;
  losses: number;
  draws: number;
  currentStreak: number;
  bestStreak: number;
  totalMoves: number;
}

export interface MatchRecord {
  id: string;
  gameId: GameId;
  difficulty: Difficulty;
  /** Finer level shown in history, e.g. '5급' for baduk. */
  levelLabel?: string;
  outcome: MatchOutcome;
  moves: number;
  summary: string;
  finishedAt: string;
}

export interface MoveLogItem {
  turn: number;
  actor: 'player' | 'ai';
  notation: string;
  detail?: string;
}

export interface AppSettings {
  soundEnabled: boolean;
  showCoordinates: boolean;
  /** Legacy easy/medium/hard per game, kept in step with the level for stats. */
  difficultyByGame: Record<GameId, Difficulty>;
  /** AI level per game, as an index on that game's ladder (see engines/ladders.ts). */
  rankByGame: Record<GameId, number>;
  janggiFormation: 'MSMS' | 'SMSM' | 'MSSM' | 'SMMS';
}

export interface PersistedAppData {
  version: number;
  settings: AppSettings;
  stats: Record<GameId, GameStats>;
  history: MatchRecord[];
  activeSessions: Partial<Record<GameId, unknown>>;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

