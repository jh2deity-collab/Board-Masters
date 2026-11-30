import type { BoardGameId } from '../types/game';
import { type GomokuCoord, type GomokuState } from '../engines/gomoku';
import { computeGomokuAIMove } from '../engines/gomokuAi';
import { type ChessMove, type ChessState } from '../engines/chess';
import { computeChessAIMove } from '../engines/chessAi';
import { type JanggiMove, type JanggiState } from '../engines/janggi';
import { computeJanggiAIMove } from '../engines/janggiAi';
import { type BadukCoord, type BadukState } from '../engines/baduk';
import { computeBadukAIMove } from '../engines/badukAi';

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
