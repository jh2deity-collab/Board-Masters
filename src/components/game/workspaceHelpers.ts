import {
  type AppSettings,
  type BoardGameId,
} from '../../types/game';
import {
  type GomokuState,
  applyGomokuMove,
  createInitialGomokuState,
  formatGomokuCoord,
} from '../../engines/gomoku';
import {
  type ChessPieceType,
  type ChessState,
  applyChessMove,
  createInitialChessState,
  formatChessSquare,
} from '../../engines/chess';
import {
  JANGGI_PIECE_LABEL,
  type JanggiState,
  applyJanggiMove,
  createInitialJanggiState,
} from '../../engines/janggi';
import {
  type BadukState,
  applyBadukMove,
  createInitialBadukState,
  formatBadukCoord,
} from '../../engines/baduk';
import type { Hint } from './hint';

/** Any board game's state, for code that handles all four. */
export type AnyGameState = GomokuState | ChessState | JanggiState | BadukState;

/** Game-state helpers and rule text for GameWorkspace (pure functions, no React). */
export function isValidSavedSession(gameId: BoardGameId, session: unknown): boolean {
  if (!session || typeof session !== 'object') return false;
  const s = session as Record<string, unknown>;
  if (!Array.isArray(s.board) || !Array.isArray(s.moveLog) || !Array.isArray(s.history)) {
    return false;
  }
  if (s.status !== 'playing') return false;
  if (gameId === 'gomoku') return s.board.length === 15;
  if (gameId === 'chess') return s.board.length === 8 && typeof s.castling === 'object';
  if (gameId === 'janggi') return s.board.length === 10;
  if (gameId === 'baduk') return s.size === 19 && s.board.length === 19;
  return false;
}

export function createFreshState(gameId: BoardGameId, settings: AppSettings): AnyGameState {
  const level = settings.rankByGame[gameId];
  switch (gameId) {
    case 'gomoku':
      return createInitialGomokuState(level);
    case 'chess':
      return createInitialChessState(level);
    case 'janggi':
      return createInitialJanggiState(level, settings.janggiFormation);
    case 'baduk':
      return createInitialBadukState(level);
  }
}

export function isAITurn(gameId: BoardGameId, state: AnyGameState): boolean {
  if (state.status !== 'playing') return false;
  switch (gameId) {
    case 'gomoku':
      return (state as GomokuState).turn === 2;
    case 'chess':
      return (state as ChessState).turn === 'b';
    case 'janggi':
      return (state as JanggiState).turn === 'han';
    case 'baduk':
      return (state as BadukState).turn === 2;
  }
}

export const CHESS_VALUE: Record<ChessPieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CHESS_PIECE_NAME: Record<ChessPieceType, string> = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' };

/** Is a suggested move still legal on the live position? (guards against a stale answer) */
export function hintIsLegal(gameId: BoardGameId, state: AnyGameState, h: Hint): boolean {
  if (h.kind === 'pass') return true;
  if (h.kind === 'point') {
    if (gameId === 'gomoku') return !applyGomokuMove(state as GomokuState, h.at.row, h.at.col).error;
    if (gameId === 'baduk') return !applyBadukMove(state as BadukState, h.at.row, h.at.col).error;
    return false;
  }
  if (gameId === 'chess') return !applyChessMove(state as ChessState, h.from, h.to, h.promotion).error;
  if (gameId === 'janggi') return !applyJanggiMove(state as JanggiState, h.from, h.to).error;
  return false;
}

/** Short Korean description of a hint for the player plate. */
export function describeHint(gameId: BoardGameId, state: AnyGameState, h: Hint): string {
  if (h.kind === 'pass') return gameId === 'janggi' ? '한수쉼을 권합니다' : '패스를 권합니다';
  if (h.kind === 'point') {
    return gameId === 'baduk' ? formatBadukCoord(19, h.at.row, h.at.col) : formatGomokuCoord(h.at.row, h.at.col);
  }
  if (gameId === 'chess') {
    const p = (state as ChessState).board[h.from.row][h.from.col];
    const name = p ? `${CHESS_PIECE_NAME[p.type]} ` : '';
    return `${name}${formatChessSquare(h.from.row, h.from.col)} → ${formatChessSquare(h.to.row, h.to.col)}`;
  }
  const p = (state as JanggiState).board[h.from.row][h.from.col];
  const label = p ? JANGGI_PIECE_LABEL[p.side][p.type] : null;
  return label ? `${label.korean}(${label.hanja}) 이동` : '이동';
}

export const RULES: Record<BoardGameId, string> = {
  gomoku: '흑돌(선공)로 가로·세로·대각선 중 한 방향으로 5개의 돌을 먼저 연속으로 놓으면 승리합니다.',
  chess:
    '백으로 선공합니다. 캐슬링·앙파상·폰 프로모션, 3회 동형 반복과 50수 무승부 규칙이 모두 적용됩니다.',
  janggi:
    '초(楚)가 선공합니다. 궁성 대각선 이동, 포(包)의 다리 넘기(포끼리 넘기·잡기 불가), 마·상의 멱(길막) 규칙이 반영됩니다.',
  baduk:
    '자충수와 패(Ko) 규칙이 적용됩니다. 양측이 연속으로 패스하면 덤 6.5집을 반영해 자동으로 계가합니다.',
};
