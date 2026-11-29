import type { Difficulty, MoveLogItem } from '../types/game';
import { janggiAIProfile } from './janggiRank.ts';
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

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < JANGGI_ROWS && c >= 0 && c < JANGGI_COLS;
}

function opposite(side: JanggiSide): JanggiSide {
  return side === 'cho' ? 'han' : 'cho';
}

function cloneBoard(board: (JanggiPiece | null)[][]): (JanggiPiece | null)[][] {
  return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

function inPalace(r: number, c: number, side?: JanggiSide): boolean {
  if (c < 3 || c > 5) return false;
  if (side === 'han') return r >= 0 && r <= 2;
  if (side === 'cho') return r >= 7 && r <= 9;
  return (r >= 0 && r <= 2) || (r >= 7 && r <= 9);
}

// Palace diagonal 1-step adjacency map (only corners <-> center have diagonal lines in Janggi)
const PALACE_DIAGONAL_NEIGHBORS: Record<string, JanggiCoord[]> = {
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
const PALACE_DIAGONAL_LINES: { start: JanggiCoord; mid: JanggiCoord; end: JanggiCoord }[] = [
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

// --- Janggi AI ---
//
// The search runs on a flat 90-square Int8Array with in-place make/unmake, which is far
// cheaper than the cloned 2D boards the rules layer uses. Square = row * 9 + col.
// Piece code = type (1..7) | 8 for han. Move = from | (to << 7).
// Search: iterative deepening negamax alpha-beta (PVS) with a transposition table,
// check extensions, null-move pruning, late-move reductions, killer/history ordering
// and a capture quiescence search.

const T_KING = 1;
const T_GUARD = 2;
const T_CHARIOT = 3;
const T_CANNON = 4;
const T_HORSE = 5;
const T_ELEPHANT = 6;
const T_SOLDIER = 7;
const HAN_BIT = 8;

const TYPE_CODE: Record<JanggiPieceType, number> = {
  king: T_KING,
  guard: T_GUARD,
  chariot: T_CHARIOT,
  cannon: T_CANNON,
  horse: T_HORSE,
  elephant: T_ELEPHANT,
  soldier: T_SOLDIER,
};

/** Material by type code (index 0 unused, king 0). */
const PIECE_VALUE = [0, 0, 300, 1300, 700, 500, 320, 200];

// --- Precomputed geometry -------------------------------------------------------------

const sqOf = (r: number, c: number) => r * 9 + c;

const ORTHO_RAYS: number[][][] = [];
const DIAG_RAYS: number[][][] = []; // chariot palace-diagonal rays
const CANNON_DIAG: number[][] = []; // flat [screen, dest, ...]
const HORSE_MOVES: number[][] = []; // flat [block, target, ...]
const ELEPH_MOVES: number[][] = []; // flat [b1, b2, target, ...]
const HORSE_ATT: number[][] = []; // flat [from, block, ...]
const ELEPH_ATT: number[][] = []; // flat [from, b1, b2, ...]
const SOLDIER_MOVES: number[][][] = [[], []]; // [side][sq] -> targets
const SOLDIER_ATT: number[][][] = [[], []]; // [side][sq] -> origins
const PALACE_STEPS: number[][][] = [[], []]; // [side][sq] -> king/guard targets

(function buildTables() {
  for (let s = 0; s < 90; s++) {
    ORTHO_RAYS.push([]);
    DIAG_RAYS.push([]);
    CANNON_DIAG.push([]);
    HORSE_MOVES.push([]);
    ELEPH_MOVES.push([]);
    HORSE_ATT.push([]);
    ELEPH_ATT.push([]);
    for (let side = 0; side < 2; side++) {
      SOLDIER_MOVES[side].push([]);
      SOLDIER_ATT[side].push([]);
      PALACE_STEPS[side].push([]);
    }
  }
  const ortho = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const s = sqOf(r, c);
      for (const [dr, dc] of ortho) {
        const ray: number[] = [];
        let nr = r + dr;
        let nc = c + dc;
        while (inBounds(nr, nc)) {
          ray.push(sqOf(nr, nc));
          nr += dr;
          nc += dc;
        }
        if (ray.length) ORTHO_RAYS[s].push(ray);
      }
      const horse: [number, number, number, number][] = [
        [-1, 0, -2, -1],
        [-1, 0, -2, 1],
        [1, 0, 2, -1],
        [1, 0, 2, 1],
        [0, -1, -1, -2],
        [0, -1, 1, -2],
        [0, 1, -1, 2],
        [0, 1, 1, 2],
      ];
      for (const [mr, mc, tr, tc] of horse) {
        if (inBounds(r + mr, c + mc) && inBounds(r + tr, c + tc)) {
          const b = sqOf(r + mr, c + mc);
          const t = sqOf(r + tr, c + tc);
          HORSE_MOVES[s].push(b, t);
          HORSE_ATT[t].push(s, b);
        }
      }
      const eleph: [number, number, number, number, number, number][] = [
        [-1, 0, -2, -1, -3, -2],
        [-1, 0, -2, 1, -3, 2],
        [1, 0, 2, -1, 3, -2],
        [1, 0, 2, 1, 3, 2],
        [0, -1, -1, -2, -2, -3],
        [0, -1, 1, -2, 2, -3],
        [0, 1, -1, 2, -2, 3],
        [0, 1, 1, 2, 2, 3],
      ];
      for (const [m1r, m1c, m2r, m2c, tr, tc] of eleph) {
        if (inBounds(r + m1r, c + m1c) && inBounds(r + m2r, c + m2c) && inBounds(r + tr, c + tc)) {
          const b1 = sqOf(r + m1r, c + m1c);
          const b2 = sqOf(r + m2r, c + m2c);
          const t = sqOf(r + tr, c + tc);
          ELEPH_MOVES[s].push(b1, b2, t);
          ELEPH_ATT[t].push(s, b1, b2);
        }
      }
      for (let side = 0; side < 2; side++) {
        const sideName: JanggiSide = side ? 'han' : 'cho';
        // Soldier
        const fwd = side ? 1 : -1;
        const targets: number[] = [];
        for (const [dr, dc] of [
          [fwd, 0],
          [0, -1],
          [0, 1],
        ]) {
          if (inBounds(r + dr, c + dc)) targets.push(sqOf(r + dr, c + dc));
        }
        if (inPalace(r, c, opposite(sideName))) {
          for (const n of PALACE_DIAGONAL_NEIGHBORS[`${r},${c}`] ?? []) {
            if (n.row === r + fwd) targets.push(sqOf(n.row, n.col));
          }
        }
        SOLDIER_MOVES[side][s] = targets;
        for (const t of targets) SOLDIER_ATT[side][t].push(s);
        // King / guard
        if (inPalace(r, c, sideName)) {
          const steps: number[] = [];
          for (const [dr, dc] of ortho) {
            if (inPalace(r + dr, c + dc, sideName)) steps.push(sqOf(r + dr, c + dc));
          }
          for (const n of PALACE_DIAGONAL_NEIGHBORS[`${r},${c}`] ?? []) {
            if (inPalace(n.row, n.col, sideName)) steps.push(sqOf(n.row, n.col));
          }
          PALACE_STEPS[side][s] = steps;
        }
      }
    }
  }
  for (const line of PALACE_DIAGONAL_LINES) {
    const s = sqOf(line.start.row, line.start.col);
    const mid = sqOf(line.mid.row, line.mid.col);
    const end = sqOf(line.end.row, line.end.col);
    DIAG_RAYS[s].push([mid, end]);
    CANNON_DIAG[s].push(mid, end);
  }
  for (const center of [sqOf(1, 4), sqOf(8, 4)]) {
    const r = Math.floor(center / 9);
    for (const n of PALACE_DIAGONAL_NEIGHBORS[`${r},4`]) DIAG_RAYS[center].push([sqOf(n.row, n.col)]);
  }
})();

// --- Search board state ---------------------------------------------------------------

const B = new Int8Array(90);
const kingSq = [0, 0]; // [cho, han]
let hashLo = 0;
let hashHi = 0;

let rngState = 0x2545f491;
function rand32(): number {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  return rngState | 0;
}
const Z_LO = new Int32Array(16 * 90);
const Z_HI = new Int32Array(16 * 90);
for (let i = 0; i < Z_LO.length; i++) {
  Z_LO[i] = rand32();
  Z_HI[i] = rand32();
}
const Z_SIDE_LO = rand32();
const Z_SIDE_HI = rand32();

/** Loads a rules-layer board; hash includes `side` to move. */
function loadSearchBoard(board: (JanggiPiece | null)[][], side: number): void {
  hashLo = 0;
  hashHi = 0;
  kingSq[0] = -1;
  kingSq[1] = -1;
  for (let r = 0; r < JANGGI_ROWS; r++) {
    for (let c = 0; c < JANGGI_COLS; c++) {
      const s = sqOf(r, c);
      const p = board[r][c];
      if (!p) {
        B[s] = 0;
        continue;
      }
      const code = TYPE_CODE[p.type] | (p.side === 'han' ? HAN_BIT : 0);
      B[s] = code;
      hashLo ^= Z_LO[code * 90 + s];
      hashHi ^= Z_HI[code * 90 + s];
      if (p.type === 'king') kingSq[p.side === 'han' ? 1 : 0] = s;
    }
  }
  if (side) {
    hashLo ^= Z_SIDE_LO;
    hashHi ^= Z_SIDE_HI;
  }
}

/** Plays a move in place (also flips the side-to-move hash). Returns the captured code. */
function makeMove(m: number): number {
  const f = m & 127;
  const t = m >> 7;
  const p = B[f];
  const cap = B[t];
  hashLo ^= Z_LO[p * 90 + f] ^ Z_LO[p * 90 + t] ^ Z_SIDE_LO;
  hashHi ^= Z_HI[p * 90 + f] ^ Z_HI[p * 90 + t] ^ Z_SIDE_HI;
  if (cap) {
    hashLo ^= Z_LO[cap * 90 + t];
    hashHi ^= Z_HI[cap * 90 + t];
  }
  B[t] = p;
  B[f] = 0;
  if ((p & 7) === T_KING) kingSq[p & HAN_BIT ? 1 : 0] = t;
  return cap;
}

function unmakeMove(m: number, cap: number, lo: number, hi: number): void {
  const f = m & 127;
  const t = m >> 7;
  const p = B[t];
  B[f] = p;
  B[t] = cap;
  if ((p & 7) === T_KING) kingSq[p & HAN_BIT ? 1 : 0] = f;
  hashLo = lo;
  hashHi = hi;
}

/** Is square `sq` attacked by `by` (0 cho, 1 han)? Covers every piece that can reach an enemy palace. */
function isSquareAttacked(sq: number, by: number): boolean {
  if (sq < 0) return true;
  const opp = by ? HAN_BIT : 0;
  const CH = T_CHARIOT | opp;
  const CN = T_CANNON | opp;
  const rays = ORTHO_RAYS[sq];
  for (let k = 0; k < rays.length; k++) {
    const ray = rays[k];
    let i = 0;
    let q = 0;
    for (; i < ray.length; i++) {
      q = B[ray[i]];
      if (q) break;
    }
    if (i >= ray.length) continue;
    if (q === CH) return true;
    if ((q & 7) === T_CANNON) continue;
    for (i++; i < ray.length; i++) {
      q = B[ray[i]];
      if (q) {
        if (q === CN) return true;
        break;
      }
    }
  }
  const drays = DIAG_RAYS[sq];
  for (let k = 0; k < drays.length; k++) {
    const ray = drays[k];
    for (let i = 0; i < ray.length; i++) {
      const q = B[ray[i]];
      if (q) {
        if (q === CH) return true;
        break;
      }
    }
  }
  const cd = CANNON_DIAG[sq];
  for (let k = 0; k < cd.length; k += 2) {
    const sc = B[cd[k]];
    if (sc && (sc & 7) !== T_CANNON && B[cd[k + 1]] === CN) return true;
  }
  const HO = T_HORSE | opp;
  const ha = HORSE_ATT[sq];
  for (let k = 0; k < ha.length; k += 2) {
    if (B[ha[k]] === HO && B[ha[k + 1]] === 0) return true;
  }
  const EL = T_ELEPHANT | opp;
  const ea = ELEPH_ATT[sq];
  for (let k = 0; k < ea.length; k += 3) {
    if (B[ea[k]] === EL && B[ea[k + 1]] === 0 && B[ea[k + 2]] === 0) return true;
  }
  const SO = T_SOLDIER | opp;
  const sa = SOLDIER_ATT[by][sq];
  for (let k = 0; k < sa.length; k++) {
    if (B[sa[k]] === SO) return true;
  }
  return false;
}

/** Pseudo-legal moves for `side` into `out`; returns the count. */
function genMoves(side: number, out: Int32Array, capsOnly: boolean): number {
  let n = 0;
  const own = side ? HAN_BIT : 0;
  for (let s = 0; s < 90; s++) {
    const p = B[s];
    if (p === 0 || (p & HAN_BIT) !== own) continue;
    switch (p & 7) {
      case T_KING:
      case T_GUARD: {
        const st = PALACE_STEPS[side][s];
        for (let k = 0; k < st.length; k++) {
          const to = st[k];
          const q = B[to];
          if (q === 0 ? !capsOnly : (q & HAN_BIT) !== own) out[n++] = s | (to << 7);
        }
        break;
      }
      case T_CHARIOT: {
        const rays = ORTHO_RAYS[s];
        for (let k = 0; k < rays.length; k++) {
          const ray = rays[k];
          for (let i = 0; i < ray.length; i++) {
            const to = ray[i];
            const q = B[to];
            if (q === 0) {
              if (!capsOnly) out[n++] = s | (to << 7);
            } else {
              if ((q & HAN_BIT) !== own) out[n++] = s | (to << 7);
              break;
            }
          }
        }
        const drays = DIAG_RAYS[s];
        for (let k = 0; k < drays.length; k++) {
          const ray = drays[k];
          for (let i = 0; i < ray.length; i++) {
            const to = ray[i];
            const q = B[to];
            if (q === 0) {
              if (!capsOnly) out[n++] = s | (to << 7);
            } else {
              if ((q & HAN_BIT) !== own) out[n++] = s | (to << 7);
              break;
            }
          }
        }
        break;
      }
      case T_CANNON: {
        const rays = ORTHO_RAYS[s];
        for (let k = 0; k < rays.length; k++) {
          const ray = rays[k];
          let i = 0;
          for (; i < ray.length; i++) if (B[ray[i]]) break;
          if (i >= ray.length || (B[ray[i]] & 7) === T_CANNON) continue;
          for (i++; i < ray.length; i++) {
            const to = ray[i];
            const q = B[to];
            if (q === 0) {
              if (!capsOnly) out[n++] = s | (to << 7);
            } else {
              if ((q & HAN_BIT) !== own && (q & 7) !== T_CANNON) out[n++] = s | (to << 7);
              break;
            }
          }
        }
        const cd = CANNON_DIAG[s];
        for (let k = 0; k < cd.length; k += 2) {
          const sc = B[cd[k]];
          if (!sc || (sc & 7) === T_CANNON) continue;
          const to = cd[k + 1];
          const q = B[to];
          if (q === 0) {
            if (!capsOnly) out[n++] = s | (to << 7);
          } else if ((q & HAN_BIT) !== own && (q & 7) !== T_CANNON) out[n++] = s | (to << 7);
        }
        break;
      }
      case T_HORSE: {
        const hm = HORSE_MOVES[s];
        for (let k = 0; k < hm.length; k += 2) {
          if (B[hm[k]]) continue;
          const to = hm[k + 1];
          const q = B[to];
          if (q === 0 ? !capsOnly : (q & HAN_BIT) !== own) out[n++] = s | (to << 7);
        }
        break;
      }
      case T_ELEPHANT: {
        const em = ELEPH_MOVES[s];
        for (let k = 0; k < em.length; k += 3) {
          if (B[em[k]] || B[em[k + 1]]) continue;
          const to = em[k + 2];
          const q = B[to];
          if (q === 0 ? !capsOnly : (q & HAN_BIT) !== own) out[n++] = s | (to << 7);
        }
        break;
      }
      case T_SOLDIER: {
        const sm = SOLDIER_MOVES[side][s];
        for (let k = 0; k < sm.length; k++) {
          const to = sm[k];
          const q = B[to];
          if (q === 0 ? !capsOnly : (q & HAN_BIT) !== own) out[n++] = s | (to << 7);
        }
        break;
      }
    }
  }
  return n;
}

// --- Evaluation ------------------------------------------------------------------------

const KOMI = 150;

function palaceDanger(units: number, defenders: number): number {
  if (units < 3) return 0;
  const v = units * units * (4 + 2 * (2 - defenders));
  return v > 700 ? 700 : v;
}

/** Static evaluation, positive = good for han. */
function evaluateSearchBoard(): number {
  let score = KOMI; // Han komi (덤)
  let pieces = 0;
  let cannonBalance = 0;
  let horseBalance = 0;
  // Pressure on the enemy palace (attack units) and guards kept, by side.
  let att0 = 0;
  let att1 = 0;
  let guards0 = 0;
  let guards1 = 0;
  for (let s = 0; s < 90; s++) {
    const p = B[s];
    if (!p) continue;
    const side = p & HAN_BIT ? 1 : 0;
    const own = side ? HAN_BIT : 0;
    const t = p & 7;
    const r = (s / 9) | 0;
    const c = s - r * 9;
    const rel = side ? r : 9 - r; // rows from own back rank
    const center = 4 - Math.abs(c - 4);
    const inEnemyZone = rel >= 7 && c >= 2 && c <= 6;
    const nearPalace = rel >= 6 && c >= 2 && c <= 6;
    let v = PIECE_VALUE[t];
    if (t !== T_KING) pieces++;
    switch (t) {
      case T_SOLDIER: {
        const prog = rel - 3;
        if (prog > 0) v += prog * 16;
        if (rel >= 7 && c >= 3 && c <= 5) {
          v += 40;
          if (side) att1 += 2;
          else att0 += 2;
        }
        if (rel === 9) v -= 40; // stuck on the last rank: sideways only
        v += center * 4;
        break;
      }
      case T_CHARIOT: {
        let mob = 0;
        const rays = ORTHO_RAYS[s];
        for (let k = 0; k < rays.length; k++) {
          const ray = rays[k];
          for (let i = 0; i < ray.length; i++) {
            const q = B[ray[i]];
            if (q === 0) mob++;
            else {
              if ((q & HAN_BIT) !== own) mob++;
              break;
            }
          }
        }
        v += mob * 5;
        if (inEnemyZone) v += 35;
        if (nearPalace) {
          if (side) att1 += 3;
          else att0 += 3;
        }
        break;
      }
      case T_CANNON: {
        let mob = 0;
        const rays = ORTHO_RAYS[s];
        for (let k = 0; k < rays.length; k++) {
          const ray = rays[k];
          let i = 0;
          for (; i < ray.length; i++) if (B[ray[i]]) break;
          if (i >= ray.length || (B[ray[i]] & 7) === T_CANNON) continue;
          for (i++; i < ray.length; i++) {
            const q = B[ray[i]];
            if (q === 0) mob++;
            else {
              if ((q & HAN_BIT) !== own && (q & 7) !== T_CANNON) mob += 2;
              break;
            }
          }
        }
        v += mob * 4;
        if (inEnemyZone) v += 15;
        if (nearPalace) {
          if (side) att1 += 2;
          else att0 += 2;
        }
        cannonBalance += side ? 1 : -1;
        break;
      }
      case T_HORSE: {
        let mob = 0;
        const hm = HORSE_MOVES[s];
        for (let k = 0; k < hm.length; k += 2) {
          if (B[hm[k]]) continue;
          const q = B[hm[k + 1]];
          if (q === 0 || (q & HAN_BIT) !== own) mob++;
        }
        v += mob * 10 + Math.min(rel, 6) * 6 + center * 6;
        if (inEnemyZone) v += 25;
        if (nearPalace) {
          if (side) att1 += 2;
          else att0 += 2;
        }
        horseBalance += side ? 1 : -1;
        break;
      }
      case T_ELEPHANT: {
        let mob = 0;
        const em = ELEPH_MOVES[s];
        for (let k = 0; k < em.length; k += 3) {
          if (B[em[k]] || B[em[k + 1]]) continue;
          const q = B[em[k + 2]];
          if (q === 0 || (q & HAN_BIT) !== own) mob++;
        }
        v += mob * 5 + Math.min(rel, 5) * 4 + center * 4;
        break;
      }
      case T_GUARD: {
        if (side) guards1++;
        else guards0++;
        // Guards are best kept next to their king.
        const k = kingSq[side];
        if (k >= 0) {
          const kr = (k / 9) | 0;
          const kc = k - kr * 9;
          if (Math.abs(kr - r) <= 1 && Math.abs(kc - c) <= 1) v += 20;
        }
        break;
      }
      case T_KING: {
        if (rel === 1 && c === 4) v += 25;
        else if (rel === 2) v -= 20;
        break;
      }
    }
    score += side ? v : -v;
  }
  // Cannons need screens and fade as the board empties; horses gain.
  score += cannonBalance * (pieces - 24) * 8;
  score += horseBalance * (30 - pieces) * 3;
  // Palace safety: attackers near a palace hurt more the fewer guards defend it.
  score += palaceDanger(att1, guards0) - palaceDanger(att0, guards1);
  return score;
}

// --- Search ---------------------------------------------------------------------------

const MATE = 100_000;
const MATE_BOUND = MATE - 1000;
const INF = 1_000_000;
const MAX_PLY = 64;
const TT_BITS = 19;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttKey = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Int8Array(TT_SIZE);

const moveBuf: Int32Array[] = [];
const orderBuf: Int32Array[] = [];
for (let i = 0; i < MAX_PLY + 16; i++) {
  moveBuf.push(new Int32Array(256));
  orderBuf.push(new Int32Array(256));
}
const killers = new Int32Array((MAX_PLY + 16) * 2);
const historyTable = new Int32Array(2 << 14);

let nodes = 0;
let deadline = 0;
let stopped = false;
let quiesceDepth = 8;
let quietCap = 999;
let ttOwner = -1;
let pruneOk = true;

function clearSearchTables(): void {
  ttKey.fill(0);
  ttMove.fill(0);
  ttFlag.fill(0);
  historyTable.fill(0);
}

function evalFor(side: number): number {
  const e = evaluateSearchBoard();
  return side ? e : -e;
}

function scoreToTT(v: number, ply: number): number {
  if (v > MATE_BOUND) return v + ply;
  if (v < -MATE_BOUND) return v - ply;
  return v;
}
function scoreFromTT(v: number, ply: number): number {
  if (v > MATE_BOUND) return v - ply;
  if (v < -MATE_BOUND) return v + ply;
  return v;
}

function ttStore(depth: number, flag: number, score: number, move: number, ply: number): void {
  const idx = hashLo & TT_MASK;
  // Depth-preferred replacement, but always refresh entries of the same position.
  if (ttFlag[idx] !== 0 && ttKey[idx] !== hashHi && ttDepth[idx] > depth + 2) return;
  ttKey[idx] = hashHi;
  ttMove[idx] = move;
  ttScore[idx] = scoreToTT(score, ply);
  ttDepth[idx] = depth;
  ttFlag[idx] = flag;
}

/** Selects the best-ordered move from i..n-1 and swaps it into slot i. */
function pickMove(moves: Int32Array, order: Int32Array, i: number, n: number): number {
  let bi = i;
  let bs = order[i];
  for (let j = i + 1; j < n; j++) {
    if (order[j] > bs) {
      bs = order[j];
      bi = j;
    }
  }
  if (bi !== i) {
    const tm = moves[i];
    moves[i] = moves[bi];
    moves[bi] = tm;
    const to = order[i];
    order[i] = order[bi];
    order[bi] = to;
  }
  return moves[i];
}

function captureOrder(m: number): number {
  const victim = B[m >> 7];
  const attacker = B[m & 127];
  return PIECE_VALUE[victim & 7] * 16 - PIECE_VALUE[attacker & 7];
}

function timeUp(): boolean {
  if ((++nodes & 1023) === 0 && Date.now() > deadline) stopped = true;
  return stopped;
}

function quiesce(side: number, alpha: number, beta: number, ply: number, qd: number): number {
  if (timeUp()) return 0;
  const inCheck = qd < 2 && isSquareAttacked(kingSq[side], side ^ 1);
  let best = -INF;
  if (!inCheck) {
    const stand = evalFor(side);
    if (stand >= beta || qd >= quiesceDepth || ply >= MAX_PLY + 8) return stand;
    if (stand > alpha) alpha = stand;
    best = stand;
  }
  const moves = moveBuf[ply];
  const order = orderBuf[ply];
  const n = genMoves(side, moves, !inCheck);
  for (let i = 0; i < n; i++) {
    const m = moves[i];
    order[i] = B[m >> 7] ? 1_000_000 + captureOrder(m) : historyTable[(side << 14) | m];
  }
  const standPat = best;
  let legal = 0;
  for (let i = 0; i < n; i++) {
    const m = pickMove(moves, order, i, n);
    if (!inCheck && standPat + PIECE_VALUE[B[m >> 7] & 7] + 250 < alpha) continue; // delta pruning
    const lo = hashLo;
    const hi = hashHi;
    const cap = makeMove(m);
    if (isSquareAttacked(kingSq[side], side ^ 1)) {
      unmakeMove(m, cap, lo, hi);
      continue;
    }
    legal++;
    const v = -quiesce(side ^ 1, -beta, -alpha, ply + 1, qd + 1);
    unmakeMove(m, cap, lo, hi);
    if (stopped) return 0;
    if (v > best) {
      best = v;
      if (v > alpha) {
        alpha = v;
        if (alpha >= beta) break;
      }
    }
  }
  if (inCheck && legal === 0) return -MATE + ply;
  return best;
}

function hasPieces(side: number): boolean {
  const own = side ? HAN_BIT : 0;
  for (let s = 0; s < 90; s++) {
    const p = B[s];
    if (p && (p & HAN_BIT) === own) {
      const t = p & 7;
      if (t === T_CHARIOT || t === T_CANNON || t === T_HORSE) return true;
    }
  }
  return false;
}

/** LMR_TABLE[min(depth, 31) * 64 + min(moveNumber, 63)]: late-move reduction in plies. */
const LMR_TABLE = new Uint8Array(32 * 64);
for (let d = 1; d < 32; d++) {
  for (let k = 1; k < 64; k++) LMR_TABLE[d * 64 + k] = Math.floor(0.5 + (Math.log(d) * Math.log(k)) / 2.25);
}
/** countermove[side << 14 | previous move]: the quiet reply that last refuted it. */
const countermove = new Int32Array(2 << 14);
const moveStack = new Int32Array(MAX_PLY + 16);
const quietsBuf: Int32Array[] = [];
for (let i = 0; i < MAX_PLY + 16; i++) quietsBuf.push(new Int32Array(64));
const HIST_CAP = 50_000_000;

// Position hashes of the game (recent plies) and the current search path, for repetitions.
const REP_LO = new Int32Array(256 + MAX_PLY + 16);
const REP_HI = new Int32Array(256 + MAX_PLY + 16);
let repCount = 0;
let rootSide = 1;

function isRepetition(): boolean {
  for (let i = repCount - 2; i >= 0; i -= 2) {
    if (REP_LO[i] === hashLo && REP_HI[i] === hashHi) return true;
  }
  return false;
}

/**
 * The rules have no repetition draw, but a repeated position means no progress. It is
 * scored as the komi-neutral balance with a small penalty for the side the AI plays, so the
 * AI keeps pressing when ahead and is happy to repeat only when behind.
 */
function repetitionScore(side: number): number {
  const neutral = side ? KOMI : -KOMI;
  return side === rootSide ? neutral - 30 : neutral + 30;
}

/** Likely-losing capture: a more valuable piece takes a defended one. Used for ordering. */
function badCapture(m: number, side: number): boolean {
  const gain = PIECE_VALUE[B[m >> 7] & 7] - PIECE_VALUE[B[m & 127] & 7];
  if (gain >= 0 || (B[m & 127] & 7) === T_KING) return false;
  return isSquareAttacked(m >> 7, side ^ 1);
}

function negamax(side: number, depth: number, alpha: number, beta: number, ply: number, nullOk: boolean): number {
  if (timeUp()) return 0;
  if (isRepetition()) return repetitionScore(side);
  const inCheck = isSquareAttacked(kingSq[side], side ^ 1);
  if (inCheck && ply < MAX_PLY - 4) depth++;
  if (depth <= 0 || ply >= MAX_PLY) {
    return quiesceDepth > 0 ? quiesce(side, alpha, beta, ply, 0) : evalFor(side);
  }
  const pvNode = beta - alpha > 1;
  // Mate distance pruning.
  if (-MATE + ply >= beta) return -MATE + ply;
  if (MATE - ply - 1 <= alpha) return MATE - ply - 1;

  const idx = hashLo & TT_MASK;
  let ttm = 0;
  if (ttFlag[idx] !== 0 && ttKey[idx] === hashHi) {
    ttm = ttMove[idx];
    if (!pvNode && ttDepth[idx] >= depth) {
      const s = scoreFromTT(ttScore[idx], ply);
      const f = ttFlag[idx];
      if (f === TT_EXACT || (f === TT_LOWER && s >= beta) || (f === TT_UPPER && s <= alpha)) return s;
    }
  }

  const staticEval = inCheck ? -INF : evalFor(side);
  if (!pvNode && !inCheck && Math.abs(beta) < MATE_BOUND) {
    // Reverse futility pruning.
    if (pruneOk && depth <= 3 && staticEval - 200 * depth >= beta) return staticEval;
    // Null move (passing is legal in this game when not in check, so this is sound-ish).
    if (nullOk && depth >= 3 && staticEval >= beta && hasPieces(side)) {
      const lo = hashLo;
      const hi = hashHi;
      hashLo ^= Z_SIDE_LO;
      hashHi ^= Z_SIDE_HI;
      moveStack[ply] = 0;
      const R = depth >= 6 ? 3 : 2;
      const v = -negamax(side ^ 1, depth - 1 - R, -beta, -beta + 1, ply + 1, false);
      hashLo = lo;
      hashHi = hi;
      if (stopped) return 0;
      if (v >= beta) return v >= MATE_BOUND ? beta : v;
    }
  }

  const moves = moveBuf[ply];
  const order = orderBuf[ply];
  const quiets = quietsBuf[ply];
  const n = genMoves(side, moves, false);
  const k1 = killers[ply * 2];
  const k2 = killers[ply * 2 + 1];
  const prev = ply > 0 ? moveStack[ply - 1] : 0;
  const cm = prev ? countermove[(side << 14) | prev] : 0;
  for (let i = 0; i < n; i++) {
    const m = moves[i];
    if (m === ttm) order[i] = 2_000_000_000;
    else if (B[m >> 7]) order[i] = (badCapture(m, side) ? -1_000_000_000 : 1_000_000_000) + captureOrder(m);
    else if (m === k1) order[i] = 900_000_000;
    else if (m === k2) order[i] = 800_000_000;
    else if (m === cm) order[i] = 700_000_000;
    else order[i] = historyTable[(side << 14) | m];
  }

  const futile =
    pruneOk && !pvNode && !inCheck && depth <= 3 && Math.abs(alpha) < MATE_BOUND && staticEval + 150 + 200 * depth <= alpha;
  const lmpLimit = pruneOk && !pvNode && !inCheck && depth <= 4 ? 4 + depth * depth : 999;
  let best = -INF;
  let bestMove = 0;
  let legal = 0;
  let nq = 0;
  const origAlpha = alpha;
  REP_LO[repCount] = hashLo;
  REP_HI[repCount] = hashHi;
  repCount++;
  for (let i = 0; i < n; i++) {
    const m = pickMove(moves, order, i, n);
    const isCap = B[m >> 7] !== 0;
    if (!isCap && !inCheck && legal > 0 && nq >= quietCap) continue;
    const lo = hashLo;
    const hi = hashHi;
    const cap = makeMove(m);
    if (isSquareAttacked(kingSq[side], side ^ 1)) {
      unmakeMove(m, cap, lo, hi);
      continue;
    }
    legal++;
    let givesCheck = false;
    if (!isCap && legal > 1) {
      givesCheck = isSquareAttacked(kingSq[side ^ 1], side);
      if (!givesCheck && best > -MATE_BOUND && (futile || nq >= lmpLimit)) {
        unmakeMove(m, cap, lo, hi);
        continue;
      }
    }
    if (!isCap && nq < 64) quiets[nq] = m;
    if (!isCap) nq++;
    moveStack[ply] = m;
    let v: number;
    if (legal === 1) {
      v = -negamax(side ^ 1, depth - 1, -beta, -alpha, ply + 1, true);
    } else {
      let r = 0;
      if (depth >= 3 && !isCap && !inCheck && !givesCheck && legal > 2) {
        r = LMR_TABLE[Math.min(depth, 31) * 64 + Math.min(legal, 63)];
        if (pvNode) r--;
        if (m === k1 || m === k2 || m === cm) r--;
        const h = historyTable[(side << 14) | m];
        if (h > 20_000) r--;
        else if (h < 0) r++;
        if (r < 0) r = 0;
        if (r > depth - 2) r = depth - 2;
      }
      v = -negamax(side ^ 1, depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
      if (!stopped && v > alpha && r > 0) v = -negamax(side ^ 1, depth - 1, -alpha - 1, -alpha, ply + 1, true);
      if (!stopped && v > alpha && v < beta) v = -negamax(side ^ 1, depth - 1, -beta, -alpha, ply + 1, true);
    }
    unmakeMove(m, cap, lo, hi);
    if (stopped) {
      repCount--;
      return 0;
    }
    if (v > best) {
      best = v;
      bestMove = m;
      if (v > alpha) {
        alpha = v;
        if (alpha >= beta) {
          if (!isCap) {
            if (killers[ply * 2] !== m) {
              killers[ply * 2 + 1] = killers[ply * 2];
              killers[ply * 2] = m;
            }
            const bonus = depth * depth;
            const hidx = (side << 14) | m;
            historyTable[hidx] = Math.min(historyTable[hidx] + bonus, HIST_CAP);
            const lim = Math.min(nq, 64);
            for (let q = 0; q < lim; q++) {
              const qm = quiets[q];
              if (qm === m) continue;
              const qi = (side << 14) | qm;
              historyTable[qi] = Math.max(historyTable[qi] - bonus, -HIST_CAP);
            }
            if (prev) countermove[(side << 14) | prev] = m;
          }
          break;
        }
      }
    }
  }
  repCount--;
  if (legal === 0) return -MATE + ply; // no legal move = loss (외통수)
  ttStore(depth, best >= beta ? TT_LOWER : best > origAlpha ? TT_EXACT : TT_UPPER, best, bestMove, ply);
  return best;
}

/** Diagnostics from the last search (completed depth, nodes, root score for han). */
export const janggiSearchInfo = { depth: 0, nodes: 0, score: 0 };

function toCode(m: JanggiMove): number {
  return sqOf(m.from.row, m.from.col) | (sqOf(m.to.row, m.to.col) << 7);
}

export function computeJanggiAIMove(state: JanggiState): JanggiMove | null {
  if (state.status !== 'playing' || state.turn !== 'han') return null;
  const legal = getLegalJanggiMoves(state.board, 'han');
  if (legal.length === 0) return null;

  const rank = clampRank(state.rank ?? DEFAULT_RANK);
  const profile = janggiAIProfile(rank);

  // Careless move (weak ranks): any legal move
  if (Math.random() < profile.blunder) {
    return legal[Math.floor(Math.random() * legal.length)];
  }

  const start = Date.now();
  deadline = start + profile.timeMs;
  stopped = false;
  nodes = 0;
  quiesceDepth = profile.quiesce;
  quietCap = profile.innerBreadth;
  if (ttOwner !== rank) {
    clearSearchTables();
    ttOwner = rank;
  }
  killers.fill(0);
  for (let i = 0; i < historyTable.length; i++) historyTable[i] >>= 2;

  // Recent game positions (for repetition scoring), then the root position.
  repCount = 0;
  const hist = state.history ?? [];
  for (let i = Math.max(0, hist.length - 200); i < hist.length; i++) {
    loadSearchBoard(hist[i].board, hist[i].turn === 'han' ? 1 : 0);
    REP_LO[repCount] = hashLo;
    REP_HI[repCount] = hashHi;
    repCount++;
  }
  loadSearchBoard(state.board, 1);
  rootSide = 1;
  pruneOk = true;
  REP_LO[repCount] = hashLo;
  REP_HI[repCount] = hashHi;
  repCount++;
  const codes = legal.map(toCode);
  // Initial root order: captures by MVV-LVA first, then the rest.
  const initial = codes.map((m, i) => ({ i, s: B[m >> 7] ? captureOrder(m) + 100_000 : 0 }));
  initial.sort((a, b) => b.s - a.s);
  let rootOrder = initial.slice(0, Math.max(1, profile.breadth)).map((x) => x.i);

  // Sampling among several moves needs their true values (within a margin of the best).
  const exact = profile.pool > 1 || profile.noise > 0;
  const margin = profile.tolerance + 2 * profile.noise + 1;

  let finalScores: Map<number, number> | null = null;
  for (let d = 1; d <= profile.depth; d++) {
    const scores = new Map<number, number>();
    let alpha = -INF;
    let bestSoFar = -INF;
    for (let k = 0; k < rootOrder.length; k++) {
      const i = rootOrder[k];
      const m = codes[i];
      const lo = hashLo;
      const hi = hashHi;
      const cap = makeMove(m);
      moveStack[0] = m;
      let v: number;
      if (exact) {
        const a = bestSoFar === -INF ? -INF : bestSoFar - margin;
        v = -negamax(0, d - 1, -INF, -a, 1, true);
      } else if (k === 0) {
        v = -negamax(0, d - 1, -INF, INF, 1, true);
      } else {
        v = -negamax(0, d - 1, -alpha - 1, -alpha, 1, true);
        if (!stopped && v > alpha) v = -negamax(0, d - 1, -INF, -alpha, 1, true);
      }
      unmakeMove(m, cap, lo, hi);
      if (stopped) break;
      scores.set(i, v);
      if (v > bestSoFar) bestSoFar = v;
      if (v > alpha) alpha = v;
    }
    if (stopped) {
      // Keep a partial iteration only if it already found something better than the
      // previous iteration's choice (the previous best is always searched first).
      if (finalScores && scores.size > 0) {
        const prevBest = rootOrder[0];
        const prevScore = scores.get(prevBest);
        if (prevScore !== undefined) {
          let improved = false;
          for (const [, v] of scores) if (v > prevScore) improved = true;
          if (improved && !exact) finalScores = scores;
        }
      } else if (!finalScores && scores.size > 0) {
        finalScores = scores;
      }
      break;
    }
    finalScores = scores;
    janggiSearchInfo.depth = d;
    janggiSearchInfo.score = bestSoFar;
    janggiSearchInfo.nodes = nodes;
    const prev = scores;
    rootOrder = [...rootOrder].sort((a, b) => (prev.get(b) ?? -INF) - (prev.get(a) ?? -INF));
    if (bestSoFar > MATE_BOUND) break; // forced mate found
    if (Date.now() - start > profile.timeMs * 0.45) break; // next iteration would not finish
  }

  if (!finalScores || finalScores.size === 0) return legal[rootOrder[0]];

  const scored: { move: JanggiMove; score: number }[] = [];
  for (const [i, v] of finalScores) {
    scored.push({ move: legal[i], score: v + (Math.random() * 2 - 1) * profile.noise });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0].score;
  const pool = scored.slice(0, profile.pool).filter((s) => s.score >= top - profile.tolerance);
  return pool[Math.floor(Math.random() * Math.random() * pool.length)].move;
}
