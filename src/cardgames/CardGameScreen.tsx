import React, { Suspense, lazy } from 'react';
import type { CardGameId, Difficulty, MatchOutcome } from '../types/game';
import { CARD_LEVELS } from '../engines/ladders';
import type { CardGameProps, CardResult } from './shared/types';

// Each game is its own chunk, downloaded when first opened
const GAMES: Record<CardGameId, React.LazyExoticComponent<React.FC<CardGameProps>>> = {
  gostop: lazy(() => import('./gostop/GostopGame')),
  blackjack: lazy(() => import('./blackjack/BlackjackGame')),
  onecard: lazy(() => import('./onecard/OnecardGame')),
  holdem: lazy(() => import('./holdem/HoldemGame')),
};

interface Props {
  gameId: CardGameId;
  level: number;
  onChangeLevel: (gameId: CardGameId, level: number) => void;
  savedSession: unknown;
  onSaveSession: (gameId: CardGameId, session: unknown | null) => void;
  onRecordResult: (params: {
    gameId: CardGameId;
    difficulty: Difficulty;
    levelLabel?: string;
    outcome: MatchOutcome;
    moves: number;
    summary: string;
  }) => void;
  onToast: CardGameProps['onToast'];
  onExit: () => void;
}

/** Routes the app to a card game and adapts the shared stats/session plumbing. */
export const CardGameScreen: React.FC<Props> = ({
  gameId,
  level,
  onChangeLevel,
  savedSession,
  onSaveSession,
  onRecordResult,
  onToast,
  onExit,
}) => {
  const Game = GAMES[gameId];
  const spec = CARD_LEVELS[gameId];

  const record = (r: CardResult) =>
    onRecordResult({
      gameId,
      difficulty: spec ? spec.toDifficulty(level) : 'medium',
      levelLabel: spec ? `${spec.label(level)} ${spec.tier(level)}` : undefined,
      outcome: r.outcome,
      moves: r.moves,
      summary: r.summary,
    });

  return (
    <Suspense
      fallback={<div className="max-w-6xl mx-auto px-8 py-24 text-center text-sm text-slate-500">테이블을 준비하는 중…</div>}
    >
      <Game
        gameId={gameId}
        level={level}
        onChangeLevel={(v) => onChangeLevel(gameId, v)}
        savedSession={savedSession}
        onSaveSession={(s) => onSaveSession(gameId, s)}
        onRecordResult={record}
        onToast={onToast}
        onExit={onExit}
      />
    </Suspense>
  );
};
