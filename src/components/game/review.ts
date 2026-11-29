import type { BoardGameId } from '../../types/game';
import type { GomokuState } from '../../engines/gomoku';
import { isKingInCheck, type ChessState } from '../../engines/chess';
import { isJanggiInCheck, type JanggiState } from '../../engines/janggi';
import type { BadukState } from '../../engines/baduk';

type AnyState = GomokuState | ChessState | JanggiState | BadukState;

/**
 * The position after `ply` moves, rebuilt from the engine's own undo snapshots:
 * `history[i]` is the position right before move i+1, so nothing extra is recorded
 * or saved, and it always agrees with 무르기. The result is for display only
 * (boards get it with `disabled`).
 */
export function positionAt<S extends AnyState>(gameId: BoardGameId, state: S, ply: number): S {
  const total = state.moveLog.length;
  if (ply >= total || ply < 0 || !state.history[ply]) return state;
  const moveLog = state.moveLog.slice(0, ply);
  const history = state.history.slice(0, ply);

  switch (gameId) {
    case 'gomoku': {
      const snap = (state as GomokuState).history[ply];
      const s: GomokuState = {
        ...(state as GomokuState),
        board: snap.board,
        turn: snap.turn,
        lastMove: snap.lastMove,
        status: 'playing',
        winner: null,
        winningLine: [],
        moveLog,
        history: history as GomokuState['history'],
      };
      return s as S;
    }
    case 'chess': {
      const snap = (state as ChessState).history[ply];
      const s: ChessState = {
        ...(state as ChessState),
        ...snap,
        inCheck: isKingInCheck(snap.board, snap.turn),
        status: 'playing',
        endReason: undefined,
        moveLog,
        history: history as ChessState['history'],
      };
      return s as S;
    }
    case 'janggi': {
      const snap = (state as JanggiState).history[ply];
      const s: JanggiState = {
        ...(state as JanggiState),
        ...snap,
        inCheck: isJanggiInCheck(snap.board, snap.turn),
        status: 'playing',
        endReason: undefined,
        moveLog,
        history: history as JanggiState['history'],
      };
      return s as S;
    }
    case 'baduk': {
      const snap = (state as BadukState).history[ply];
      const s: BadukState = {
        ...(state as BadukState),
        ...snap,
        status: 'playing',
        endReason: undefined,
        finalScore: null,
        moveLog,
        history: history as BadukState['history'],
      };
      return s as S;
    }
  }
}
