import type { Difficulty, MoveLogItem } from '../types/game';
import { DEFAULT_RANK, clampRank, rankToDifficulty } from './rankLadder.ts';

export const GOMOKU_SIZE = 15;
export type GomokuCell = 0 | 1 | 2; // 0: empty, 1: Black (Player), 2: White (AI)

export interface GomokuCoord {
  row: number;
  col: number;
}

export interface GomokuSnapshot {
  board: GomokuCell[][];
  turn: 1 | 2;
  lastMove: GomokuCoord | null;
  moveCount: number;
}

export interface GomokuState {
  board: GomokuCell[][];
  turn: 1 | 2;
  status: 'playing' | 'win' | 'loss' | 'draw';
  winner: 1 | 2 | null;
  winningLine: GomokuCoord[];
  lastMove: GomokuCoord | null;
  moveLog: MoveLogItem[];
  history: GomokuSnapshot[];
  /** Coarse bucket for shared stats code; derived from `rank`. */
  difficulty: Difficulty;
  /** AI strength: 0 = 18급 … 26 = 9단. */
  rank: number;
}

const COLS = 'ABCDEFGHIJKLMNO';
const DIRS: readonly [number, number][] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

export function formatGomokuCoord(row: number, col: number): string {
  return `${COLS[col] ?? '?'}${GOMOKU_SIZE - row}`;
}

export function createInitialGomokuState(rank: number = DEFAULT_RANK): GomokuState {
  const r = clampRank(rank);
  const board: GomokuCell[][] = Array.from({ length: GOMOKU_SIZE }, () =>
    Array<GomokuCell>(GOMOKU_SIZE).fill(0)
  );
  return {
    board,
    turn: 1,
    status: 'playing',
    winner: null,
    winningLine: [],
    lastMove: null,
    moveLog: [],
    history: [],
    difficulty: rankToDifficulty(r),
    rank: r,
  };
}

function cloneBoard(board: GomokuCell[][]): GomokuCell[][] {
  return board.map((row) => [...row]);
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < GOMOKU_SIZE && c >= 0 && c < GOMOKU_SIZE;
}

export function findGomokuWinLine(
  board: GomokuCell[][],
  row: number,
  col: number,
  player: 1 | 2
): GomokuCoord[] {
  for (const [dr, dc] of DIRS) {
    const line: GomokuCoord[] = [{ row, col }];

    let r = row + dr;
    let c = col + dc;
    while (inBounds(r, c) && board[r][c] === player) {
      line.push({ row: r, col: c });
      r += dr;
      c += dc;
    }

    r = row - dr;
    c = col - dc;
    while (inBounds(r, c) && board[r][c] === player) {
      line.unshift({ row: r, col: c });
      r -= dr;
      c -= dc;
    }

    if (line.length >= 5) {
      return line;
    }
  }
  return [];
}

export function applyGomokuMove(
  state: GomokuState,
  row: number,
  col: number
): { state: GomokuState; error?: string } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }
  if (!inBounds(row, col)) {
    return { state, error: '유효하지 않은 좌표입니다.' };
  }
  if (state.board[row][col] !== 0) {
    return { state, error: '이미 돌이 놓여 있는 자리입니다.' };
  }

  const player = state.turn;
  const nextBoard = cloneBoard(state.board);
  nextBoard[row][col] = player;

  const snapshot: GomokuSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const winLine = findGomokuWinLine(nextBoard, row, col, player);
  const nextMoveNumber = state.moveLog.length + 1;
  const isFull = nextMoveNumber >= GOMOKU_SIZE * GOMOKU_SIZE;

  let status: GomokuState['status'] = 'playing';
  let winner: 1 | 2 | null = null;
  if (winLine.length >= 5) {
    status = player === 1 ? 'win' : 'loss';
    winner = player;
  } else if (isFull) {
    status = 'draw';
  }

  const logItem: MoveLogItem = {
    turn: nextMoveNumber,
    actor: player === 1 ? 'player' : 'ai',
    notation: formatGomokuCoord(row, col),
    detail: winLine.length >= 5 ? '5목 완성!' : undefined,
  };

  return {
    state: {
      ...state,
      board: nextBoard,
      turn: player === 1 ? 2 : 1,
      status,
      winner,
      winningLine: winLine,
      lastMove: { row, col },
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
  };
}

export function undoGomokuMove(state: GomokuState): GomokuState {
  if (state.history.length === 0) return state;
  // Pop back to player's turn (usually 2 plies if AI already replied, or 1 ply if player won/AI hasn't moved)
  const stepsToPop = state.turn === 1 && state.history.length >= 2 ? 2 : 1;
  const targetIndex = Math.max(0, state.history.length - stepsToPop);
  const snap = state.history[targetIndex];
  return {
    ...state,
    board: cloneBoard(snap.board),
    turn: snap.turn,
    status: 'playing',
    winner: null,
    winningLine: [],
    lastMove: snap.lastMove,
    moveLog: state.moveLog.slice(0, snap.moveCount),
    history: state.history.slice(0, targetIndex),
  };
}
