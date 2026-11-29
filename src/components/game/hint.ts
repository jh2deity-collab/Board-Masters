import type { BoardGameId } from '../../types/game';
import type { GomokuCell, GomokuCoord, GomokuState } from '../../engines/gomoku';
import type { ChessCoord, ChessMove, ChessPiece, ChessState } from '../../engines/chess';
import type { JanggiCoord, JanggiMove, JanggiPiece, JanggiState } from '../../engines/janggi';
import { hashBadukBoard, type BadukCell, type BadukCoord, type BadukState } from '../../engines/baduk';
import { LEVELS } from '../../engines/ladders';
import type { AIGameState, AIMove } from '../../utils/aiCompute';

/**
 * The engines' search always plays the AI side (white / 漢 / white stones). To ask the
 * same search for the *player's* best move, the position is handed over seen from the
 * other side: colours swapped, and for chess / 장기 the board flipped top to bottom so
 * pawns and soldiers still advance the way the engine expects. Both games are symmetric
 * under that transform, so the answer maps straight back.
 */

/** A suggested move in real board coordinates. */
export type Hint =
  | { kind: 'point'; at: { row: number; col: number } }
  | { kind: 'move'; from: { row: number; col: number }; to: { row: number; col: number }; promotion?: ChessMove['promotion'] }
  | { kind: 'pass' };

const swapCell = <T extends 0 | 1 | 2>(c: T): T => (c === 1 ? 2 : c === 2 ? 1 : 0) as T;

function flipRows<T>(board: T[][], map: (cell: T) => T): T[][] {
  return board.map((_, r) => board[board.length - 1 - r].map(map));
}

const flipChessCoord = (c: ChessCoord): ChessCoord => ({ row: 7 - c.row, col: c.col });
const flipJanggiCoord = (c: JanggiCoord): JanggiCoord => ({ row: 9 - c.row, col: c.col });

function mirrorChess(s: ChessState, rank: number): ChessState {
  const swap = (p: ChessPiece | null): ChessPiece | null =>
    p ? { type: p.type, color: p.color === 'w' ? 'b' : 'w' } : null;
  return {
    ...s,
    board: flipRows(s.board, swap),
    turn: s.turn === 'w' ? 'b' : 'w',
    castling: { wK: s.castling.bK, wQ: s.castling.bQ, bK: s.castling.wK, bQ: s.castling.wQ },
    enPassant: s.enPassant ? flipChessCoord(s.enPassant) : null,
    positionCounts: {},
    capturedByWhite: [...s.capturedByBlack],
    capturedByBlack: [...s.capturedByWhite],
    lastMove: s.lastMove ? { from: flipChessCoord(s.lastMove.from), to: flipChessCoord(s.lastMove.to) } : null,
    history: [],
    rank,
  };
}

function mirrorJanggi(s: JanggiState, rank: number): JanggiState {
  const swap = (p: JanggiPiece | null): JanggiPiece | null =>
    p ? { type: p.type, side: p.side === 'cho' ? 'han' : 'cho' } : null;
  return {
    ...s,
    board: flipRows(s.board, swap),
    turn: s.turn === 'cho' ? 'han' : 'cho',
    capturedByCho: [...s.capturedByHan],
    capturedByHan: [...s.capturedByCho],
    lastMove: s.lastMove ? { from: flipJanggiCoord(s.lastMove.from), to: flipJanggiCoord(s.lastMove.to) } : null,
    history: [],
    rank,
  };
}

function mirrorBaduk(s: BadukState, rank: number): BadukState {
  const swapBoard = (b: BadukCell[][]) => b.map((row) => row.map(swapCell));
  // The ko check compares against the hash of an earlier board: find it and swap it too.
  let prevHash: string | null = null;
  if (s.previousBoardHash) {
    for (let i = s.history.length - 1; i >= 0; i--) {
      if (hashBadukBoard(s.history[i].board) === s.previousBoardHash) {
        prevHash = hashBadukBoard(swapBoard(s.history[i].board));
        break;
      }
    }
  }
  return {
    ...s,
    board: swapBoard(s.board),
    turn: s.turn === 1 ? 2 : 1,
    capturesByBlack: s.capturesByWhite,
    capturesByWhite: s.capturesByBlack,
    previousBoardHash: prevHash,
    // komi still belongs to the real White, now the engine's opponent
    komi: -s.komi,
    history: [],
    rank,
  };
}

function mirrorGomoku(s: GomokuState, rank: number): GomokuState {
  return {
    ...s,
    board: s.board.map((row) => row.map((c) => swapCell<GomokuCell>(c))),
    turn: s.turn === 1 ? 2 : 1,
    history: [],
    rank,
  };
}

/** The position to send to the AI so that it searches for the player's move at full strength. */
export function hintRequestState(gameId: BoardGameId, state: AIGameState): AIGameState {
  const rank = LEVELS[gameId].max;
  switch (gameId) {
    case 'gomoku':
      return mirrorGomoku(state as GomokuState, rank);
    case 'chess':
      return mirrorChess(state as ChessState, rank);
    case 'janggi':
      return mirrorJanggi(state as JanggiState, rank);
    case 'baduk':
      return mirrorBaduk(state as BadukState, rank);
  }
}

/** Maps the AI's answer for the mirrored position back onto the real board. */
export function hintFromAIMove(gameId: BoardGameId, move: AIMove): Hint | null {
  if (move === 'pass') return gameId === 'baduk' ? { kind: 'pass' } : null;
  if (!move) return gameId === 'janggi' ? { kind: 'pass' } : null;
  switch (gameId) {
    case 'gomoku':
    case 'baduk': {
      const m = move as GomokuCoord | BadukCoord;
      return { kind: 'point', at: { row: m.row, col: m.col } };
    }
    case 'chess': {
      const m = move as ChessMove;
      return { kind: 'move', from: flipChessCoord(m.from), to: flipChessCoord(m.to), promotion: m.promotion };
    }
    case 'janggi': {
      const m = move as JanggiMove;
      return { kind: 'move', from: flipJanggiCoord(m.from), to: flipJanggiCoord(m.to) };
    }
  }
}
