import {
  ALL_GAME_IDS,
  AppSettings,
  Difficulty,
  GameId,
  GameStats,
  MatchOutcome,
  MatchRecord,
  PersistedAppData,
} from '../types/game';
import { levelSpecFor } from '../engines/ladders';

const STORAGE_KEY = 'board_masters_v1';
const SCHEMA_VERSION = 1;
const MAX_HISTORY_ITEMS = 60;

/** Builds a record with one entry per game (board and card). */
function perGame<T>(make: (id: GameId) => T): Record<GameId, T> {
  return Object.fromEntries(ALL_GAME_IDS.map((id) => [id, make(id)])) as Record<GameId, T>;
}

export function createEmptyStats(): GameStats {
  return {
    wins: 0,
    losses: 0,
    draws: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalMoves: 0,
  };
}

export function createDefaultSettings(): AppSettings {
  return {
    soundEnabled: true,
    showCoordinates: true,
    difficultyByGame: perGame<Difficulty>(() => 'medium'),
    janggiFormation: 'MSMS',
    rankByGame: perGame((id) => levelSpecFor(id)?.defaultValue ?? 0),
  };
}

export function createDefaultData(): PersistedAppData {
  return {
    version: SCHEMA_VERSION,
    settings: createDefaultSettings(),
    stats: perGame(() => createEmptyStats()),
    history: [],
    activeSessions: {},
  };
}

export interface StorageLoadResult {
  data: PersistedAppData;
  warning?: string;
}

export function loadAppData(): StorageLoadResult {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { data: createDefaultData() };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { data: createDefaultData() };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedAppData>;
    if (!parsed || typeof parsed !== 'object') {
      return {
        data: createDefaultData(),
        warning: '저장 데이터가 손상되어 기본 상태로 초기화했습니다.',
      };
    }

    const defaults = createDefaultData();

    // Older saves carried a 9×9 / 13×13 size choice; only 19×19 exists now.
    const legacySettings = { ...(parsed.settings ?? {}) } as Record<string, unknown>;
    delete legacySettings.badukSize;
    // Rank ladder: an interim `badukRank` key, or nothing but easy/medium/hard
    const legacyBadukRank = legacySettings.badukRank;
    delete legacySettings.badukRank;
    const savedRanks = (legacySettings.rankByGame ?? {}) as Partial<Record<GameId, number>>;
    delete legacySettings.rankByGame;
    const sessions: Record<string, unknown> =
      parsed.activeSessions && typeof parsed.activeSessions === 'object'
        ? { ...parsed.activeSessions }
        : {};
    const savedBaduk = sessions.baduk as { size?: number } | undefined;
    if (savedBaduk && savedBaduk.size !== 19) delete sessions.baduk;

    const levelFor = (id: GameId) => {
      const spec = levelSpecFor(id);
      if (!spec) return 0;
      if (id === 'baduk' && savedRanks.baduk === undefined && typeof legacyBadukRank === 'number') {
        return spec.clamp(legacyBadukRank);
      }
      return spec.clamp(savedRanks[id] ?? spec.fromDifficulty(parsed.settings?.difficultyByGame?.[id]));
    };

    const merged: PersistedAppData = {
      version: SCHEMA_VERSION,
      settings: {
        ...defaults.settings,
        ...(legacySettings as Partial<PersistedAppData['settings']>),
        difficultyByGame: {
          ...defaults.settings.difficultyByGame,
          ...(parsed.settings?.difficultyByGame ?? {}),
        },
        // A saved level wins; otherwise derive one from the old easy/medium/hard choice
        rankByGame: perGame(levelFor),
      },
      stats: perGame((id) => ({ ...createEmptyStats(), ...(parsed.stats?.[id] ?? {}) })),
      history: Array.isArray(parsed.history)
        ? parsed.history.slice(0, MAX_HISTORY_ITEMS)
        : [],
      activeSessions: sessions,
    };
    return { data: merged };
  } catch {
    return {
      data: createDefaultData(),
      warning: '브라우저 저장소를 읽는 중 문제가 발생해 초기화했습니다.',
    };
  }
}

export function saveAppData(data: PersistedAppData): { ok: boolean; error?: string } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ok: false, error: 'localStorage를 사용할 수 없는 환경입니다.' };
  }
  try {
    const serialized = JSON.stringify(data);
    window.localStorage.setItem(STORAGE_KEY, serialized);
    return { ok: true };
  } catch {
    // Fallback: prune oldest history items and retry once
    try {
      const compact: PersistedAppData = {
        ...data,
        history: data.history.slice(0, 15),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
      return {
        ok: true,
        error: '저장 공간이 부족해 오래된 대국 기록 일부를 정리했습니다.',
      };
    } catch {
      return {
        ok: false,
        error: '브라우저 저장 공간이 가득 차서 진행 상태를 저장하지 못했습니다.',
      };
    }
  }
}

export function recordMatchResult(
  current: PersistedAppData,
  params: {
    gameId: GameId;
    difficulty: Difficulty;
    levelLabel?: string;
    outcome: MatchOutcome;
    moves: number;
    summary: string;
  }
): PersistedAppData {
  const prevStats = current.stats[params.gameId] ?? createEmptyStats();
  const nextStreak = params.outcome === 'win' ? prevStats.currentStreak + 1 : 0;
  const nextStats: GameStats = {
    wins: prevStats.wins + (params.outcome === 'win' ? 1 : 0),
    losses: prevStats.losses + (params.outcome === 'loss' ? 1 : 0),
    draws: prevStats.draws + (params.outcome === 'draw' ? 1 : 0),
    currentStreak: nextStreak,
    bestStreak: Math.max(prevStats.bestStreak, nextStreak),
    totalMoves: prevStats.totalMoves + params.moves,
  };

  const entry: MatchRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    gameId: params.gameId,
    difficulty: params.difficulty,
    levelLabel: params.levelLabel,
    outcome: params.outcome,
    moves: params.moves,
    summary: params.summary,
    finishedAt: new Date().toISOString(),
  };

  const nextSessions = { ...current.activeSessions };
  delete nextSessions[params.gameId];

  return {
    ...current,
    stats: {
      ...current.stats,
      [params.gameId]: nextStats,
    },
    history: [entry, ...current.history].slice(0, MAX_HISTORY_ITEMS),
    activeSessions: nextSessions,
  };
}

export function clearAllAppData(): PersistedAppData {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return createDefaultData();
}
