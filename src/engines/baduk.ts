import type { Difficulty, MoveLogItem } from '../types/game';
import { DEFAULT_RANK, clampRank, rankToDifficulty } from './rankLadder.ts';

/** Only the official 19×19 board is offered. */
export type BadukSize = 19;
export const BADUK_SIZE: BadukSize = 19;
export type BadukCell = 0 | 1 | 2; // 0: empty, 1: Black (Player), 2: White (AI)

export interface BadukCoord {
  row: number;
  col: number;
}

export interface BadukScoreResult {
  blackStones: number;
  whiteStones: number;
  blackTerritory: number;
  whiteTerritory: number;
  blackTotal: number;
  whiteTotal: number; // includes Komi
  komi: number;
  territoryMap: BadukCell[][];
}

export interface BadukSnapshot {
  board: BadukCell[][];
  turn: 1 | 2;
  capturesByBlack: number;
  capturesByWhite: number;
  consecutivePasses: number;
  previousBoardHash: string | null;
  lastMove: BadukCoord | null;
  moveCount: number;
}

export interface BadukState {
  size: BadukSize;
  board: BadukCell[][];
  turn: 1 | 2;
  capturesByBlack: number; // white stones captured by black
  capturesByWhite: number; // black stones captured by white
  consecutivePasses: number;
  previousBoardHash: string | null; // for simple Ko rule
  komi: number;
  status: 'playing' | 'win' | 'loss' | 'draw';
  endReason?: string;
  finalScore: BadukScoreResult | null;
  lastMove: BadukCoord | null;
  moveLog: MoveLogItem[];
  history: BadukSnapshot[];
  /** Coarse bucket for shared stats code; derived from `rank`. */
  difficulty: Difficulty;
  /** AI strength: 0 = 18급 … 26 = 9단 (see rankLadder.ts). */
  rank: number;
}

const COLS = 'ABCDEFGHJKLMNOPQRST'; // Standard Go omits 'I'
export const ORTHO: readonly [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export function formatBadukCoord(size: BadukSize, row: number, col: number): string {
  return `${COLS[col] ?? '?'}${size - row}`;
}

function cloneBoard(board: BadukCell[][]): BadukCell[][] {
  return board.map((r) => [...r]);
}

export function hashBadukBoard(board: BadukCell[][]): string {
  return board.map((r) => r.join('')).join('|');
}

export function inBounds(size: number, r: number, c: number): boolean {
  return r >= 0 && r < size && c >= 0 && c < size;
}

export function createInitialBadukState(
  rank: number = DEFAULT_RANK,
  size: BadukSize = BADUK_SIZE
): BadukState {
  const r = clampRank(rank);
  const board: BadukCell[][] = Array.from({ length: size }, () =>
    Array<BadukCell>(size).fill(0)
  );
  return {
    size,
    board,
    turn: 1,
    capturesByBlack: 0,
    capturesByWhite: 0,
    consecutivePasses: 0,
    previousBoardHash: null,
    komi: 6.5,
    status: 'playing',
    finalScore: null,
    lastMove: null,
    moveLog: [],
    history: [],
    difficulty: rankToDifficulty(r),
    rank: r,
  };
}

export interface GroupInfo {
  stones: BadukCoord[];
  liberties: BadukCoord[];
}

export function getGroupInfo(board: BadukCell[][], row: number, col: number): GroupInfo {
  const size = board.length;
  const color = board[row][col];
  if (color === 0) return { stones: [], liberties: [] };

  const visited = new Uint8Array(size * size);
  const libSeen = new Uint8Array(size * size);
  const stones: BadukCoord[] = [];
  const liberties: BadukCoord[] = [];
  const queue: BadukCoord[] = [{ row, col }];
  visited[row * size + col] = 1;

  while (queue.length > 0) {
    const curr = queue.pop()!;
    stones.push(curr);

    for (const [dr, dc] of ORTHO) {
      const nr = curr.row + dr;
      const nc = curr.col + dc;
      if (!inBounds(size, nr, nc)) continue;
      const idx = nr * size + nc;
      const cell = board[nr][nc];
      if (cell === 0) {
        if (!libSeen[idx]) {
          libSeen[idx] = 1;
          liberties.push({ row: nr, col: nc });
        }
      } else if (cell === color && !visited[idx]) {
        visited[idx] = 1;
        queue.push({ row: nr, col: nc });
      }
    }
  }

  return { stones, liberties };
}

export interface MoveSimulation {
  valid: boolean;
  reason?: string;
  nextBoard?: BadukCell[][];
  capturedCount?: number;
  ownLiberties?: number;
}

export function simulateBadukMove(
  board: BadukCell[][],
  row: number,
  col: number,
  color: 1 | 2,
  previousBoardHash: string | null
): MoveSimulation {
  const size = board.length;
  if (!inBounds(size, row, col)) {
    return { valid: false, reason: '유효하지 않은 좌표입니다.' };
  }
  if (board[row][col] !== 0) {
    return { valid: false, reason: '이미 돌이 놓여 있는 자리입니다.' };
  }

  const next = cloneBoard(board);
  next[row][col] = color;
  const opp: 1 | 2 = color === 1 ? 2 : 1;

  // Capture adjacent opponent groups with 0 liberties
  let capturedCount = 0;
  for (const [dr, dc] of ORTHO) {
    const nr = row + dr;
    const nc = col + dc;
    if (!inBounds(size, nr, nc) || next[nr][nc] !== opp) continue;
    const grp = getGroupInfo(next, nr, nc);
    if (grp.liberties.length === 0) {
      for (const s of grp.stones) {
        next[s.row][s.col] = 0;
        capturedCount++;
      }
    }
  }

  // Check suicide rule
  const ownGroup = getGroupInfo(next, row, col);
  if (ownGroup.liberties.length === 0) {
    return { valid: false, reason: '자충수(활로가 없는 자리)에는 착수할 수 없습니다.' };
  }

  // Check simple Ko rule
  const nextHash = hashBadukBoard(next);
  if (previousBoardHash && nextHash === previousBoardHash) {
    return { valid: false, reason: '패(Ko) 규칙에 따라 직전 형태로 바로 되따낼 수 없습니다.' };
  }

  return {
    valid: true,
    nextBoard: next,
    capturedCount,
    ownLiberties: ownGroup.liberties.length,
  };
}

export function scoreBadukBoard(board: BadukCell[][], komi = 6.5): BadukScoreResult {
  const size = board.length;
  const territoryMap: BadukCell[][] = Array.from({ length: size }, () =>
    Array<BadukCell>(size).fill(0)
  );
  const visited = new Uint8Array(size * size);

  let blackStones = 0;
  let whiteStones = 0;
  let blackTerritory = 0;
  let whiteTerritory = 0;

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c] === 1) {
        blackStones++;
        territoryMap[r][c] = 1;
      } else if (board[r][c] === 2) {
        whiteStones++;
        territoryMap[r][c] = 2;
      } else if (!visited[r * size + c]) {
        // Flood fill empty region
        const region: BadukCoord[] = [];
        const queue: BadukCoord[] = [{ row: r, col: c }];
        visited[r * size + c] = 1;
        let touchesBlack = false;
        let touchesWhite = false;

        while (queue.length > 0) {
          const curr = queue.pop()!;
          region.push(curr);
          for (const [dr, dc] of ORTHO) {
            const nr = curr.row + dr;
            const nc = curr.col + dc;
            if (!inBounds(size, nr, nc)) continue;
            const cell = board[nr][nc];
            if (cell === 1) touchesBlack = true;
            else if (cell === 2) touchesWhite = true;
            else if (!visited[nr * size + nc]) {
              visited[nr * size + nc] = 1;
              queue.push({ row: nr, col: nc });
            }
          }
        }

        if (touchesBlack && !touchesWhite) {
          blackTerritory += region.length;
          for (const pt of region) territoryMap[pt.row][pt.col] = 1;
        } else if (touchesWhite && !touchesBlack) {
          whiteTerritory += region.length;
          for (const pt of region) territoryMap[pt.row][pt.col] = 2;
        }
      }
    }
  }

  return {
    blackStones,
    whiteStones,
    blackTerritory,
    whiteTerritory,
    blackTotal: blackStones + blackTerritory,
    whiteTotal: whiteStones + whiteTerritory + komi,
    komi,
    territoryMap,
  };
}

export function applyBadukMove(
  state: BadukState,
  row: number,
  col: number
): { state: BadukState; error?: string; capturedCount?: number } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }

  const sim = simulateBadukMove(state.board, row, col, state.turn, state.previousBoardHash);
  if (!sim.valid || !sim.nextBoard) {
    return { state, error: sim.reason ?? '둘 수 없는 자리입니다.' };
  }

  const snapshot: BadukSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    capturesByBlack: state.capturesByBlack,
    capturesByWhite: state.capturesByWhite,
    consecutivePasses: state.consecutivePasses,
    previousBoardHash: state.previousBoardHash,
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const currentHash = hashBadukBoard(state.board);
  const captured = sim.capturedCount ?? 0;
  const capturesByBlack = state.capturesByBlack + (state.turn === 1 ? captured : 0);
  const capturesByWhite = state.capturesByWhite + (state.turn === 2 ? captured : 0);

  const logItem: MoveLogItem = {
    turn: state.moveLog.length + 1,
    actor: state.turn === 1 ? 'player' : 'ai',
    notation: formatBadukCoord(state.size, row, col),
    detail: captured > 0 ? `${captured}점 따냄!` : undefined,
  };

  return {
    state: {
      ...state,
      board: sim.nextBoard,
      turn: state.turn === 1 ? 2 : 1,
      capturesByBlack,
      capturesByWhite,
      consecutivePasses: 0,
      previousBoardHash: currentHash,
      lastMove: { row, col },
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
    capturedCount: captured,
  };
}

export function passBadukTurn(state: BadukState): { state: BadukState; error?: string } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }

  const snapshot: BadukSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    capturesByBlack: state.capturesByBlack,
    capturesByWhite: state.capturesByWhite,
    consecutivePasses: state.consecutivePasses,
    previousBoardHash: state.previousBoardHash,
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const nextPasses = state.consecutivePasses + 1;
  let status: BadukState['status'] = 'playing';
  let endReason: string | undefined;
  let finalScore: BadukScoreResult | null = null;

  if (nextPasses >= 2) {
    finalScore = scoreBadukBoard(state.board, state.komi);
    const diff = Math.abs(finalScore.blackTotal - finalScore.whiteTotal);
    if (finalScore.blackTotal > finalScore.whiteTotal) {
      status = 'win';
      endReason = `계가 완료 — 흑 ${diff.toFixed(1)}집 승 (흑 ${finalScore.blackTotal} : 백 ${finalScore.whiteTotal})`;
    } else if (finalScore.whiteTotal > finalScore.blackTotal) {
      status = 'loss';
      endReason = `계가 완료 — 백 ${diff.toFixed(1)}집 승 (흑 ${finalScore.blackTotal} : 백 ${finalScore.whiteTotal})`;
    } else {
      status = 'draw';
      endReason = `계가 완료 — 무승부 (${finalScore.blackTotal} : ${finalScore.whiteTotal})`;
    }
  }

  const logItem: MoveLogItem = {
    turn: state.moveLog.length + 1,
    actor: state.turn === 1 ? 'player' : 'ai',
    notation: 'PASS',
    detail: nextPasses >= 2 ? '종국 계가' : '차례 넘김',
  };

  return {
    state: {
      ...state,
      turn: state.turn === 1 ? 2 : 1,
      consecutivePasses: nextPasses,
      previousBoardHash: null,
      status,
      endReason,
      finalScore,
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
  };
}

export function resignBadukGame(state: BadukState): BadukState {
  if (state.status !== 'playing') return state;
  const finalScore = scoreBadukBoard(state.board, state.komi);
  return {
    ...state,
    status: 'loss',
    endReason: '흑 불계패 (기권)',
    finalScore,
  };
}

export function undoBadukMove(state: BadukState): BadukState {
  if (state.history.length === 0) return state;
  const stepsToPop = state.turn === 1 && state.history.length >= 2 ? 2 : 1;
  const targetIndex = Math.max(0, state.history.length - stepsToPop);
  const snap = state.history[targetIndex];
  return {
    ...state,
    board: cloneBoard(snap.board),
    turn: snap.turn,
    capturesByBlack: snap.capturesByBlack,
    capturesByWhite: snap.capturesByWhite,
    consecutivePasses: snap.consecutivePasses,
    previousBoardHash: snap.previousBoardHash,
    status: 'playing',
    endReason: undefined,
    finalScore: null,
    lastMove: snap.lastMove,
    moveLog: state.moveLog.slice(0, snap.moveCount),
    history: state.history.slice(0, targetIndex),
  };
}
