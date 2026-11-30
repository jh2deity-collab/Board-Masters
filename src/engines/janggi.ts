import type { Difficulty, MoveLogItem } from '../types/game';
import { DEFAULT_RANK, clampRank, rankToDifficulty } from './rankLadder.ts';

export const JANGGI_ROWS = 10;
export const JANGGI_COLS = 9;

export type JanggiSide = 'cho' | 'han'; // cho: Player (bottom, first), han: AI (top)
export type JanggiPieceType =
  | 'king'
  | 'guard'
  | 'chariot'
  | 'cannon'
  | 'horse'
  | 'elephant'
  | 'soldier';

export type JanggiFormation = 'MSMS' | 'SMSM' | 'MSSM' | 'SMMS';

export interface JanggiPiece {
  side: JanggiSide;
  type: JanggiPieceType;
}

export interface JanggiCoord {
  row: number;
  col: number;
}

export interface JanggiMove {
  from: JanggiCoord;
  to: JanggiCoord;
  captured?: JanggiPiece | null;
}

export interface JanggiSnapshot {
  board: (JanggiPiece | null)[][];
  turn: JanggiSide;
  capturedByCho: JanggiPieceType[];
  capturedByHan: JanggiPieceType[];
  consecutivePasses: number;
  lastMove: { from: JanggiCoord; to: JanggiCoord } | null;
  moveCount: number;
}

export interface JanggiState {
  board: (JanggiPiece | null)[][];
  turn: JanggiSide;
  formation: JanggiFormation;
  capturedByCho: JanggiPieceType[];
  capturedByHan: JanggiPieceType[];
  inCheck: boolean;
  consecutivePasses: number;
  status: 'playing' | 'win' | 'loss' | 'draw';
  endReason?: string;
  lastMove: { from: JanggiCoord; to: JanggiCoord } | null;
  moveLog: MoveLogItem[];
  history: JanggiSnapshot[];
  /** Coarse bucket for shared stats code; derived from `rank`. */
  difficulty: Difficulty;
  /** AI strength: 0 = 18급 … 26 = 9단 (see rankLadder.ts). */
  rank: number;
}

export const JANGGI_FORMATION_LABELS: Record<JanggiFormation, string> = {
  MSMS: '마상마상 (왼상)',
  SMSM: '상마상마 (오른상)',
  MSSM: '마상상마 (안상)',
  SMMS: '상마마상 (바깥상)',
};

export const JANGGI_PIECE_LABEL: Record<
  JanggiSide,
  Record<JanggiPieceType, { hanja: string; korean: string }>
> = {
  cho: {
    king: { hanja: '楚', korean: '초' },
    guard: { hanja: '士', korean: '사' },
    chariot: { hanja: '車', korean: '차' },
    cannon: { hanja: '包', korean: '포' },
    horse: { hanja: '馬', korean: '마' },
    elephant: { hanja: '象', korean: '상' },
    soldier: { hanja: '卒', korean: '졸' },
  },
  han: {
    king: { hanja: '漢', korean: '한' },
    guard: { hanja: '士', korean: '사' },
    chariot: { hanja: '車', korean: '차' },
    cannon: { hanja: '包', korean: '포' },
    horse: { hanja: '馬', korean: '마' },
    elephant: { hanja: '象', korean: '상' },
    soldier: { hanja: '兵', korean: '병' },
  },
};

export const JANGGI_KJA_POINTS: Record<JanggiPieceType, number> = {
  king: 0,
  chariot: 13,
  cannon: 7,
  horse: 5,
  elephant: 3,
  guard: 3,
  soldier: 2,
};

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < JANGGI_ROWS && c >= 0 && c < JANGGI_COLS;
}

export function opposite(side: JanggiSide): JanggiSide {
  return side === 'cho' ? 'han' : 'cho';
}

function cloneBoard(board: (JanggiPiece | null)[][]): (JanggiPiece | null)[][] {
  return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

export function inPalace(r: number, c: number, side?: JanggiSide): boolean {
  if (c < 3 || c > 5) return false;
  if (side === 'han') return r >= 0 && r <= 2;
  if (side === 'cho') return r >= 7 && r <= 9;
  return (r >= 0 && r <= 2) || (r >= 7 && r <= 9);
}

// Palace diagonal 1-step adjacency map (only corners <-> center have diagonal lines in Janggi)
export const PALACE_DIAGONAL_NEIGHBORS: Record<string, JanggiCoord[]> = {
  // Han palace (rows 0..2, cols 3..5)
  '0,3': [{ row: 1, col: 4 }],
  '0,5': [{ row: 1, col: 4 }],
  '2,3': [{ row: 1, col: 4 }],
  '2,5': [{ row: 1, col: 4 }],
  '1,4': [
    { row: 0, col: 3 },
    { row: 0, col: 5 },
    { row: 2, col: 3 },
    { row: 2, col: 5 },
  ],
  // Cho palace (rows 7..9, cols 3..5)
  '7,3': [{ row: 8, col: 4 }],
  '7,5': [{ row: 8, col: 4 }],
  '9,3': [{ row: 8, col: 4 }],
  '9,5': [{ row: 8, col: 4 }],
  '8,4': [
    { row: 7, col: 3 },
    { row: 7, col: 5 },
    { row: 9, col: 3 },
    { row: 9, col: 5 },
  ],
};

// Opposite corner pairs across palace center for chariot / cannon diagonal lines
export const PALACE_DIAGONAL_LINES: { start: JanggiCoord; mid: JanggiCoord; end: JanggiCoord }[] = [
  { start: { row: 0, col: 3 }, mid: { row: 1, col: 4 }, end: { row: 2, col: 5 } },
  { start: { row: 2, col: 5 }, mid: { row: 1, col: 4 }, end: { row: 0, col: 3 } },
  { start: { row: 0, col: 5 }, mid: { row: 1, col: 4 }, end: { row: 2, col: 3 } },
  { start: { row: 2, col: 3 }, mid: { row: 1, col: 4 }, end: { row: 0, col: 5 } },
  { start: { row: 7, col: 3 }, mid: { row: 8, col: 4 }, end: { row: 9, col: 5 } },
  { start: { row: 9, col: 5 }, mid: { row: 8, col: 4 }, end: { row: 7, col: 3 } },
  { start: { row: 7, col: 5 }, mid: { row: 8, col: 4 }, end: { row: 9, col: 3 } },
  { start: { row: 9, col: 3 }, mid: { row: 8, col: 4 }, end: { row: 7, col: 5 } },
];

function formationPieces(formation: JanggiFormation): [JanggiPieceType, JanggiPieceType, JanggiPieceType, JanggiPieceType] {
  switch (formation) {
    case 'MSMS':
      return ['horse', 'elephant', 'horse', 'elephant'];
    case 'SMSM':
      return ['elephant', 'horse', 'elephant', 'horse'];
    case 'MSSM':
      return ['horse', 'elephant', 'elephant', 'horse'];
    case 'SMMS':
      return ['elephant', 'horse', 'horse', 'elephant'];
  }
}

export function createInitialJanggiState(
  rank: number = DEFAULT_RANK,
  formation: JanggiFormation = 'MSMS'
): JanggiState {
  const r = clampRank(rank);
  const board: (JanggiPiece | null)[][] = Array.from({ length: JANGGI_ROWS }, () =>
    Array<JanggiPiece | null>(JANGGI_COLS).fill(null)
  );

  const choOuter = formationPieces(formation);
  const hanOuter = formationPieces('MSSM'); // AI uses classic 안상

  // Han (top, rows 0..3)
  board[0][0] = { side: 'han', type: 'chariot' };
  board[0][1] = { side: 'han', type: hanOuter[0] };
  board[0][2] = { side: 'han', type: hanOuter[1] };
  board[0][3] = { side: 'han', type: 'guard' };
  board[0][5] = { side: 'han', type: 'guard' };
  board[0][6] = { side: 'han', type: hanOuter[2] };
  board[0][7] = { side: 'han', type: hanOuter[3] };
  board[0][8] = { side: 'han', type: 'chariot' };
  board[1][4] = { side: 'han', type: 'king' };
  board[2][1] = { side: 'han', type: 'cannon' };
  board[2][7] = { side: 'han', type: 'cannon' };
  for (const c of [0, 2, 4, 6, 8]) {
    board[3][c] = { side: 'han', type: 'soldier' };
  }

  // Cho (bottom, rows 6..9)
  board[9][0] = { side: 'cho', type: 'chariot' };
  board[9][1] = { side: 'cho', type: choOuter[0] };
  board[9][2] = { side: 'cho', type: choOuter[1] };
  board[9][3] = { side: 'cho', type: 'guard' };
  board[9][5] = { side: 'cho', type: 'guard' };
  board[9][6] = { side: 'cho', type: choOuter[2] };
  board[9][7] = { side: 'cho', type: choOuter[3] };
  board[9][8] = { side: 'cho', type: 'chariot' };
  board[8][4] = { side: 'cho', type: 'king' };
  board[7][1] = { side: 'cho', type: 'cannon' };
  board[7][7] = { side: 'cho', type: 'cannon' };
  for (const c of [0, 2, 4, 6, 8]) {
    board[6][c] = { side: 'cho', type: 'soldier' };
  }

  return {
    board,
    turn: 'cho',
    formation,
    capturedByCho: [],
    capturedByHan: [],
    inCheck: false,
    consecutivePasses: 0,
    status: 'playing',
    lastMove: null,
    moveLog: [],
    history: [],
    difficulty: rankToDifficulty(r),
    rank: r,
  };
}

export function calculateJanggiScores(board: (JanggiPiece | null)[][]): {
  cho: number;
  han: number;
} {
  let cho = 0;
  let han = 1.5; // KJA standard komi (덤) for Han
  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      if (p.side === 'cho') cho += JANGGI_KJA_POINTS[p.type];
      else han += JANGGI_KJA_POINTS[p.type];
    }
  }
  return { cho, han };
}

export function findJanggiKing(
  board: (JanggiPiece | null)[][],
  side: JanggiSide
): JanggiCoord | null {
  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type === 'king') {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

function generatePseudoMovesForPiece(
  board: (JanggiPiece | null)[][],
  r: number,
  c: number,
  piece: JanggiPiece
): JanggiMove[] {
  const moves: JanggiMove[] = [];
  const opp = opposite(piece.side);
  const from = { row: r, col: c };

  const pushIfValid = (nr: number, nc: number) => {
    if (!inBounds(nr, nc)) return;
    const target = board[nr][nc];
    if (!target || target.side === opp) {
      moves.push({ from, to: { row: nr, col: nc }, captured: target });
    }
  };

  if (piece.type === 'king' || piece.type === 'guard') {
    const ortho = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of ortho) {
      const nr = r + dr;
      const nc = c + dc;
      if (inPalace(nr, nc, piece.side)) {
        pushIfValid(nr, nc);
      }
    }
    const diagNeighbors = PALACE_DIAGONAL_NEIGHBORS[`${r},${c}`];
    if (diagNeighbors) {
      for (const n of diagNeighbors) {
        if (inPalace(n.row, n.col, piece.side)) {
          pushIfValid(n.row, n.col);
        }
      }
    }
  } else if (piece.type === 'chariot') {
    const ortho = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of ortho) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const target = board[nr][nc];
        if (!target) {
          moves.push({ from, to: { row: nr, col: nc } });
        } else {
          if (target.side === opp) {
            moves.push({ from, to: { row: nr, col: nc }, captured: target });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Palace diagonal movement (works inside either palace!)
    if ((r === 1 && c === 4) || (r === 8 && c === 4)) {
      const corners = PALACE_DIAGONAL_NEIGHBORS[`${r},${c}`] ?? [];
      for (const corner of corners) {
        pushIfValid(corner.row, corner.col);
      }
    } else {
      for (const line of PALACE_DIAGONAL_LINES) {
        if (line.start.row === r && line.start.col === c) {
          const midPiece = board[line.mid.row][line.mid.col];
          if (!midPiece) {
            moves.push({ from, to: line.mid });
            pushIfValid(line.end.row, line.end.col);
          } else if (midPiece.side === opp) {
            moves.push({ from, to: line.mid, captured: midPiece });
          }
        }
      }
    }
  } else if (piece.type === 'cannon') {
    const ortho = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of ortho) {
      let nr = r + dr;
      let nc = c + dc;
      let jumped = false;
      while (inBounds(nr, nc)) {
        const target = board[nr][nc];
        if (!jumped) {
          if (target) {
            // Cannot jump over another cannon!
            if (target.type === 'cannon') break;
            jumped = true;
          }
        } else {
          if (!target) {
            moves.push({ from, to: { row: nr, col: nc } });
          } else {
            // Cannot capture another cannon!
            if (target.side === opp && target.type !== 'cannon') {
              moves.push({ from, to: { row: nr, col: nc }, captured: target });
            }
            break;
          }
        }
        nr += dr;
        nc += dc;
      }
    }

    // Palace diagonal cannon jump (corner -> opposite corner over non-cannon at center)
    for (const line of PALACE_DIAGONAL_LINES) {
      if (line.start.row === r && line.start.col === c) {
        const screen = board[line.mid.row][line.mid.col];
        if (screen && screen.type !== 'cannon') {
          const dest = board[line.end.row][line.end.col];
          if (!dest) {
            moves.push({ from, to: line.end });
          } else if (dest.side === opp && dest.type !== 'cannon') {
            moves.push({ from, to: line.end, captured: dest });
          }
        }
      }
    }
  } else if (piece.type === 'horse') {
    // 1 orthogonal (must be empty - 멱) + 1 diagonal
    const dirs: [number, number, number, number][] = [
      [-1, 0, -2, -1],
      [-1, 0, -2, 1],
      [1, 0, 2, -1],
      [1, 0, 2, 1],
      [0, -1, -1, -2],
      [0, -1, 1, -2],
      [0, 1, -1, 2],
      [0, 1, 1, 2],
    ];
    for (const [mr, mc, tr, tc] of dirs) {
      const br = r + mr;
      const bc = c + mc;
      if (inBounds(br, bc) && !board[br][bc]) {
        pushIfValid(r + tr, c + tc);
      }
    }
  } else if (piece.type === 'elephant') {
    // 1 orthogonal (empty) + 1 diagonal (empty) + 1 diagonal
    const paths: [number, number, number, number, number, number][] = [
      [-1, 0, -2, -1, -3, -2],
      [-1, 0, -2, 1, -3, 2],
      [1, 0, 2, -1, 3, -2],
      [1, 0, 2, 1, 3, 2],
      [0, -1, -1, -2, -2, -3],
      [0, -1, 1, -2, 2, -3],
      [0, 1, -1, 2, -2, 3],
      [0, 1, 1, 2, 2, 3],
    ];
    for (const [m1r, m1c, m2r, m2c, tr, tc] of paths) {
      const b1r = r + m1r;
      const b1c = c + m1c;
      const b2r = r + m2r;
      const b2c = c + m2c;
      if (
        inBounds(b1r, b1c) &&
        !board[b1r][b1c] &&
        inBounds(b2r, b2c) &&
        !board[b2r][b2c]
      ) {
        pushIfValid(r + tr, c + tc);
      }
    }
  } else if (piece.type === 'soldier') {
    const forward = piece.side === 'cho' ? -1 : 1;
    pushIfValid(r + forward, c);
    pushIfValid(r, c - 1);
    pushIfValid(r, c + 1);

    // Forward-diagonal along palace lines inside enemy palace
    const enemyPalace = piece.side === 'cho' ? 'han' : 'cho';
    if (inPalace(r, c, enemyPalace)) {
      const diagNeighbors = PALACE_DIAGONAL_NEIGHBORS[`${r},${c}`];
      if (diagNeighbors) {
        for (const n of diagNeighbors) {
          if (n.row === r + forward) {
            pushIfValid(n.row, n.col);
          }
        }
      }
    }
  }

  return moves;
}

export function isJanggiInCheck(board: (JanggiPiece | null)[][], side: JanggiSide): boolean {
  const king = findJanggiKing(board, side);
  if (!king) return true;
  const opp = opposite(side);

  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const p = board[r][c];
      if (!p || p.side !== opp) continue;
      const moves = generatePseudoMovesForPiece(board, r, c, p);
      if (moves.some((m) => m.to.row === king.row && m.to.col === king.col)) {
        return true;
      }
    }
  }
  return false;
}

export function areKingsFacing(board: (JanggiPiece | null)[][]): boolean {
  const choKing = findJanggiKing(board, 'cho');
  const hanKing = findJanggiKing(board, 'han');
  if (!choKing || !hanKing || choKing.col !== hanKing.col) return false;
  const col = choKing.col;
  for (let r = hanKing.row + 1; r < choKing.row; r++) {
    if (board[r][col]) return false;
  }
  return true;
}

function applyRawJanggiMove(
  board: (JanggiPiece | null)[][],
  move: JanggiMove
): (JanggiPiece | null)[][] {
  const next = cloneBoard(board);
  const p = next[move.from.row][move.from.col];
  next[move.from.row][move.from.col] = null;
  next[move.to.row][move.to.col] = p;
  return next;
}

export function getLegalJanggiMoves(
  board: (JanggiPiece | null)[][],
  side: JanggiSide
): JanggiMove[] {
  const legal: JanggiMove[] = [];
  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const p = board[r][c];
      if (!p || p.side !== side) continue;
      const pseudo = generatePseudoMovesForPiece(board, r, c, p);
      for (const m of pseudo) {
        const nextBoard = applyRawJanggiMove(board, m);
        if (!isJanggiInCheck(nextBoard, side)) {
          legal.push(m);
        }
      }
    }
  }
  return legal;
}

export function getLegalJanggiMovesForSquare(
  state: JanggiState,
  row: number,
  col: number
): JanggiMove[] {
  if (state.status !== 'playing') return [];
  const p = state.board[row][col];
  if (!p || p.side !== state.turn) return [];
  return generatePseudoMovesForPiece(state.board, row, col, p).filter((m) => {
    const nextBoard = applyRawJanggiMove(state.board, m);
    return !isJanggiInCheck(nextBoard, state.turn);
  });
}

function formatJanggiCoord(r: number, c: number): string {
  return `${r + 1}${c + 1}`;
}

export function applyJanggiMove(
  state: JanggiState,
  from: JanggiCoord,
  to: JanggiCoord
): { state: JanggiState; error?: string; warning?: string } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }
  const piece = state.board[from.row]?.[from.col];
  if (!piece || piece.side !== state.turn) {
    return { state, error: '현재 차례의 기물을 선택해 주세요.' };
  }

  const legal = getLegalJanggiMovesForSquare(state, from.row, from.col);
  const matching = legal.find((m) => m.to.row === to.row && m.to.col === to.col);
  if (!matching) {
    return { state, error: '규칙상 이동할 수 없거나 궁이 장군에 노출됩니다.' };
  }

  const snapshot: JanggiSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    capturedByCho: [...state.capturedByCho],
    capturedByHan: [...state.capturedByHan],
    consecutivePasses: state.consecutivePasses,
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const nextBoard = applyRawJanggiMove(state.board, matching);
  const nextTurn = opposite(state.turn);

  const capturedByCho = [...state.capturedByCho];
  const capturedByHan = [...state.capturedByHan];
  if (matching.captured) {
    if (state.turn === 'cho') capturedByCho.push(matching.captured.type);
    else capturedByHan.push(matching.captured.type);
  }

  const nextInCheck = isJanggiInCheck(nextBoard, nextTurn);
  const oppMoves = getLegalJanggiMoves(nextBoard, nextTurn);
  const bikjang = areKingsFacing(nextBoard);

  let status: JanggiState['status'] = 'playing';
  let endReason: string | undefined;

  if (oppMoves.length === 0) {
    status = state.turn === 'cho' ? 'win' : 'loss';
    endReason =
      state.turn === 'cho' ? '외통수! 멋진 장군 승리입니다.' : '외통수로 패배했습니다.';
  }

  const label = JANGGI_PIECE_LABEL[piece.side][piece.type].korean;
  const notation = `${formatJanggiCoord(from.row, from.col)} ${label}${
    matching.captured ? '×' : '→'
  }${formatJanggiCoord(to.row, to.col)}`;

  const logItem: MoveLogItem = {
    turn: state.moveLog.length + 1,
    actor: state.turn === 'cho' ? 'player' : 'ai',
    notation,
    detail: oppMoves.length === 0 ? '외통수!' : nextInCheck ? '장군!' : bikjang ? '빅장 대치' : undefined,
  };

  return {
    state: {
      ...state,
      board: nextBoard,
      turn: nextTurn,
      capturedByCho,
      capturedByHan,
      inCheck: nextInCheck,
      consecutivePasses: 0,
      status,
      endReason,
      lastMove: { from, to },
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
    warning: bikjang ? '양 궁이 마주 보는 빅장(외면 불가 시 무승부) 상태입니다.' : undefined,
  };
}

export function passJanggiTurn(state: JanggiState): { state: JanggiState; error?: string } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }
  if (state.inCheck) {
    return { state, error: '장군 상태에서는 한수쉼을 할 수 없습니다.' };
  }

  const snapshot: JanggiSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    capturedByCho: [...state.capturedByCho],
    capturedByHan: [...state.capturedByHan],
    consecutivePasses: state.consecutivePasses,
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const nextPasses = state.consecutivePasses + 1;
  let status: JanggiState['status'] = 'playing';
  let endReason: string | undefined;

  if (nextPasses >= 2) {
    const scores = calculateJanggiScores(state.board);
    if (scores.cho > scores.han) {
      status = 'win';
      endReason = `양측 한수쉼 — 점수 판정 승 (초 ${scores.cho} : 한 ${scores.han})`;
    } else if (scores.han > scores.cho) {
      status = 'loss';
      endReason = `양측 한수쉼 — 점수 판정 패 (초 ${scores.cho} : 한 ${scores.han})`;
    } else {
      status = 'draw';
      endReason = `양측 한수쉼 — 동점 무승부 (${scores.cho} : ${scores.han})`;
    }
  }

  const logItem: MoveLogItem = {
    turn: state.moveLog.length + 1,
    actor: state.turn === 'cho' ? 'player' : 'ai',
    notation: '한수쉼',
    detail: nextPasses >= 2 ? '점수 판정' : undefined,
  };

  return {
    state: {
      ...state,
      turn: opposite(state.turn),
      consecutivePasses: nextPasses,
      status,
      endReason,
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
  };
}

export function undoJanggiMove(state: JanggiState): JanggiState {
  if (state.history.length === 0) return state;
  const stepsToPop = state.turn === 'cho' && state.history.length >= 2 ? 2 : 1;
  const targetIndex = Math.max(0, state.history.length - stepsToPop);
  const snap = state.history[targetIndex];
  return {
    ...state,
    board: cloneBoard(snap.board),
    turn: snap.turn,
    capturedByCho: [...snap.capturedByCho],
    capturedByHan: [...snap.capturedByHan],
    inCheck: isJanggiInCheck(snap.board, snap.turn),
    consecutivePasses: snap.consecutivePasses,
    status: 'playing',
    endReason: undefined,
    lastMove: snap.lastMove,
    moveLog: state.moveLog.slice(0, snap.moveCount),
    history: state.history.slice(0, targetIndex),
  };
}
