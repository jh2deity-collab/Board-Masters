import type { BoardGameId } from '../types/game';
import { computeGomokuAIMove, type GomokuCoord, type GomokuState } from '../engines/gomoku';
import { computeChessAIMove, type ChessMove, type ChessState } from '../engines/chess';
import { computeJanggiAIMove, type JanggiMove, type JanggiState } from '../engines/janggi';
import { computeBadukAIMove, type BadukCoord, type BadukState } from '../engines/baduk';

export type AIGameState = GomokuState | ChessState | JanggiState | BadukState;
export type AIMove = GomokuCoord | ChessMove | JanggiMove | BadukCoord | 'pass' | null;

/** Pure dispatch to each engine; shared by the worker and the main-thread fallback. */
export function computeAIMove(gameId: BoardGameId, state: AIGameState): AIMove {
  switch (gameId) {
    case 'gomoku':
      return computeGomokuAIMove(state as GomokuState);
    case 'chess':
      return computeChessAIMove(state as ChessState);
    case 'janggi':
      return computeJanggiAIMove(state as JanggiState);
    case 'baduk':
      return computeBadukAIMove(state as BadukState);
  }
}
