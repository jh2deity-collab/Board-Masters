import type { Difficulty, MoveLogItem } from '../types/game';
import { CHESS_DEFAULT_LEVEL, chessAIProfile, chessLevelToDifficulty, clampChessLevel } from './chessRank.ts';

export type ChessColor = 'w' | 'b';
export type ChessPieceType = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';

export interface ChessPiece {
  color: ChessColor;
  type: ChessPieceType;
}

export interface ChessCoord {
  row: number;
  col: number;
}

export interface CastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessMove {
  from: ChessCoord;
  to: ChessCoord;
  promotion?: 'q' | 'r' | 'b' | 'n';
  isCastling?: 'K' | 'Q';
  isEnPassant?: boolean;
  captured?: ChessPiece | null;
}

export interface ChessSnapshot {
  board: (ChessPiece | null)[][];
  turn: ChessColor;
  castling: CastlingRights;
  enPassant: ChessCoord | null;
  halfMoveClock: number;
  positionCounts: Record<string, number>;
  capturedByWhite: ChessPieceType[];
  capturedByBlack: ChessPieceType[];
  lastMove: { from: ChessCoord; to: ChessCoord } | null;
  moveCount: number;
}

export interface ChessState {
  board: (ChessPiece | null)[][];
  turn: ChessColor;
  castling: CastlingRights;
  enPassant: ChessCoord | null;
  halfMoveClock: number;
  positionCounts: Record<string, number>;
  capturedByWhite: ChessPieceType[];
  capturedByBlack: ChessPieceType[];
  inCheck: boolean;
  status: 'playing' | 'win' | 'loss' | 'draw';
  endReason?: string;
  lastMove: { from: ChessCoord; to: ChessCoord } | null;
  moveLog: MoveLogItem[];
  history: ChessSnapshot[];
  /** Coarse bucket for shared stats code; derived from `rank`. */
  difficulty: Difficulty;
  /** AI level: 0 = 400 … 20 = 2400 (see chessRank.ts). */
  rank: number;
}

const FILES = 'abcdefgh';

export function formatChessSquare(row: number, col: number): string {
  return `${FILES[col]}${8 - row}`;
}

function cloneBoard(board: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
  return board.map((row) => row.map((p) => (p ? { ...p } : null)));
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function opposite(color: ChessColor): ChessColor {
  return color === 'w' ? 'b' : 'w';
}

function positionKey(
  board: (ChessPiece | null)[][],
  turn: ChessColor,
  castling: CastlingRights,
  enPassant: ChessCoord | null
): string {
  let s = '';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      s += p ? `${p.color}${p.type}` : '..';
    }
  }
  const ep = enPassant ? `${enPassant.row}${enPassant.col}` : '-';
  const cr = `${castling.wK ? 'K' : ''}${castling.wQ ? 'Q' : ''}${castling.bK ? 'k' : ''}${castling.bQ ? 'q' : ''}`;
  return `${s}|${turn}|${cr}|${ep}`;
}

export function createInitialChessState(level: number = CHESS_DEFAULT_LEVEL): ChessState {
  const lv = clampChessLevel(level);
  const backRank: ChessPieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const board: (ChessPiece | null)[][] = Array.from({ length: 8 }, () =>
    Array<ChessPiece | null>(8).fill(null)
  );
  for (let c = 0; c < 8; c++) {
    board[0][c] = { color: 'b', type: backRank[c] };
    board[1][c] = { color: 'b', type: 'p' };
    board[6][c] = { color: 'w', type: 'p' };
    board[7][c] = { color: 'w', type: backRank[c] };
  }
  const castling: CastlingRights = { wK: true, wQ: true, bK: true, bQ: true };
  const key = positionKey(board, 'w', castling, null);

  return {
    board,
    turn: 'w',
    castling,
    enPassant: null,
    halfMoveClock: 0,
    positionCounts: { [key]: 1 },
    capturedByWhite: [],
    capturedByBlack: [],
    inCheck: false,
    status: 'playing',
    lastMove: null,
    moveLog: [],
    history: [],
    difficulty: chessLevelToDifficulty(lv),
    rank: lv,
  };
}

export function findKing(board: (ChessPiece | null)[][], color: ChessColor): ChessCoord | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

export function isSquareAttacked(
  board: (ChessPiece | null)[][],
  row: number,
  col: number,
  byColor: ChessColor
): boolean {
  // Pawns
  const pawnDir = byColor === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = row + pawnDir;
    const pc = col + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.color === byColor && p.type === 'p') return true;
    }
  }

  // Knights
  const knightOffsets = [
    [-2, -1],
    [-2, 1],
    [-1, -2],
    [-1, 2],
    [1, -2],
    [1, 2],
    [2, -1],
    [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = row + dr;
    const nc = col + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'n') return true;
    }
  }

  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (inBounds(nr, nc)) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === 'k') return true;
      }
    }
  }

  // Orthogonal (Rook / Queen)
  const ortho = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of ortho) {
    let nr = row + dr;
    let nc = col + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  // Diagonal (Bishop / Queen)
  const diag = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diag) {
    let nr = row + dr;
    let nc = col + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isKingInCheck(board: (ChessPiece | null)[][], color: ChessColor): boolean {
  const king = findKing(board, color);
  if (!king) return false;
  return isSquareAttacked(board, king.row, king.col, opposite(color));
}

function applyRawMove(board: (ChessPiece | null)[][], move: ChessMove): (ChessPiece | null)[][] {
  const next = cloneBoard(board);
  const piece = next[move.from.row][move.from.col];
  if (!piece) return next;

  next[move.from.row][move.from.col] = null;

  if (move.isEnPassant) {
    next[move.from.row][move.to.col] = null;
  }

  if (move.isCastling) {
    const r = move.from.row;
    if (move.isCastling === 'K') {
      next[r][5] = next[r][7];
      next[r][7] = null;
    } else {
      next[r][3] = next[r][0];
      next[r][0] = null;
    }
  }

  next[move.to.row][move.to.col] = move.promotion
    ? { color: piece.color, type: move.promotion }
    : piece;

  return next;
}

function generatePseudoMoves(
  board: (ChessPiece | null)[][],
  color: ChessColor,
  castling: CastlingRights,
  enPassant: ChessCoord | null
): ChessMove[] {
  const moves: ChessMove[] = [];
  const opp = opposite(color);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== color) continue;

      if (p.type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;

        const r1 = r + dir;
        if (inBounds(r1, c) && !board[r1][c]) {
          if (r1 === promoRow) {
            for (const promo of ['q', 'r', 'b', 'n'] as const) {
              moves.push({ from: { row: r, col: c }, to: { row: r1, col: c }, promotion: promo });
            }
          } else {
            moves.push({ from: { row: r, col: c }, to: { row: r1, col: c } });
            const r2 = r + dir * 2;
            if (r === startRow && !board[r2][c]) {
              moves.push({ from: { row: r, col: c }, to: { row: r2, col: c } });
            }
          }
        }

        // Captures & en passant
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(r1, nc)) continue;
          const target = board[r1][nc];
          if (target && target.color === opp) {
            if (r1 === promoRow) {
              for (const promo of ['q', 'r', 'b', 'n'] as const) {
                moves.push({
                  from: { row: r, col: c },
                  to: { row: r1, col: nc },
                  promotion: promo,
                  captured: target,
                });
              }
            } else {
              moves.push({
                from: { row: r, col: c },
                to: { row: r1, col: nc },
                captured: target,
              });
            }
          } else if (enPassant && enPassant.row === r1 && enPassant.col === nc) {
            moves.push({
              from: { row: r, col: c },
              to: { row: r1, col: nc },
              isEnPassant: true,
              captured: board[r][nc],
            });
          }
        }
      } else if (p.type === 'n') {
        const offsets = [
          [-2, -1],
          [-2, 1],
          [-1, -2],
          [-1, 2],
          [1, -2],
          [1, 2],
          [2, -1],
          [2, 1],
        ];
        for (const [dr, dc] of offsets) {
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const target = board[nr][nc];
          if (!target || target.color === opp) {
            moves.push({ from: { row: r, col: c }, to: { row: nr, col: nc }, captured: target });
          }
        }
      } else if (p.type === 'b' || p.type === 'r' || p.type === 'q') {
        const dirs: [number, number][] = [];
        if (p.type === 'b' || p.type === 'q') {
          dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        }
        if (p.type === 'r' || p.type === 'q') {
          dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
        }
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc)) {
            const target = board[nr][nc];
            if (!target) {
              moves.push({ from: { row: r, col: c }, to: { row: nr, col: nc } });
            } else {
              if (target.color === opp) {
                moves.push({
                  from: { row: r, col: c },
                  to: { row: nr, col: nc },
                  captured: target,
                });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (p.type === 'k') {
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (!inBounds(nr, nc)) continue;
            const target = board[nr][nc];
            if (!target || target.color === opp) {
              moves.push({ from: { row: r, col: c }, to: { row: nr, col: nc }, captured: target });
            }
          }
        }

        // Castling
        const homeRow = color === 'w' ? 7 : 0;
        if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
          const canK = color === 'w' ? castling.wK : castling.bK;
          const canQ = color === 'w' ? castling.wQ : castling.bQ;

          if (
            canK &&
            board[homeRow][7]?.type === 'r' &&
            board[homeRow][7]?.color === color &&
            !board[homeRow][5] &&
            !board[homeRow][6] &&
            !isSquareAttacked(board, homeRow, 5, opp) &&
            !isSquareAttacked(board, homeRow, 6, opp)
          ) {
            moves.push({
              from: { row: homeRow, col: 4 },
              to: { row: homeRow, col: 6 },
              isCastling: 'K',
            });
          }

          if (
            canQ &&
            board[homeRow][0]?.type === 'r' &&
            board[homeRow][0]?.color === color &&
            !board[homeRow][1] &&
            !board[homeRow][2] &&
            !board[homeRow][3] &&
            !isSquareAttacked(board, homeRow, 3, opp) &&
            !isSquareAttacked(board, homeRow, 2, opp)
          ) {
            moves.push({
              from: { row: homeRow, col: 4 },
              to: { row: homeRow, col: 2 },
              isCastling: 'Q',
            });
          }
        }
      }
    }
  }

  return moves;
}

export function getLegalChessMoves(
  board: (ChessPiece | null)[][],
  color: ChessColor,
  castling: CastlingRights,
  enPassant: ChessCoord | null
): ChessMove[] {
  const pseudo = generatePseudoMoves(board, color, castling, enPassant);
  return pseudo.filter((move) => {
    const nextBoard = applyRawMove(board, move);
    return !isKingInCheck(nextBoard, color);
  });
}

export function getLegalMovesForSquare(state: ChessState, row: number, col: number): ChessMove[] {
  if (state.status !== 'playing') return [];
  const piece = state.board[row][col];
  if (!piece || piece.color !== state.turn) return [];
  return getLegalChessMoves(state.board, state.turn, state.castling, state.enPassant).filter(
    (m) => m.from.row === row && m.from.col === col
  );
}

function isInsufficientMaterial(board: (ChessPiece | null)[][]): boolean {
  const pieces: { color: ChessColor; type: ChessPieceType; squareColor: number }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.type !== 'k') {
        pieces.push({ ...p, squareColor: (r + c) % 2 });
      }
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'b' || pieces[0].type === 'n')) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === 'b' &&
    pieces[1].type === 'b' &&
    pieces[0].squareColor === pieces[1].squareColor
  ) {
    return true;
  }
  return false;
}

function updateCastlingRights(
  castling: CastlingRights,
  move: ChessMove,
  movingPiece: ChessPiece
): CastlingRights {
  const next = { ...castling };
  if (movingPiece.type === 'k') {
    if (movingPiece.color === 'w') {
      next.wK = false;
      next.wQ = false;
    } else {
      next.bK = false;
      next.bQ = false;
    }
  }
  if (movingPiece.type === 'r') {
    if (move.from.row === 7 && move.from.col === 7) next.wK = false;
    if (move.from.row === 7 && move.from.col === 0) next.wQ = false;
    if (move.from.row === 0 && move.from.col === 7) next.bK = false;
    if (move.from.row === 0 && move.from.col === 0) next.bQ = false;
  }
  // If a rook is captured on its home square
  if (move.to.row === 7 && move.to.col === 7) next.wK = false;
  if (move.to.row === 7 && move.to.col === 0) next.wQ = false;
  if (move.to.row === 0 && move.to.col === 7) next.bK = false;
  if (move.to.row === 0 && move.to.col === 0) next.bQ = false;
  return next;
}

function formatChessNotation(
  move: ChessMove,
  piece: ChessPiece,
  inCheck: boolean,
  isCheckmate: boolean
): string {
  const suffix = isCheckmate ? '#' : inCheck ? '+' : '';
  if (move.isCastling === 'K') return `O-O${suffix}`;
  if (move.isCastling === 'Q') return `O-O-O${suffix}`;
  const pieceLetter = piece.type === 'p' ? '' : piece.type.toUpperCase();
  const sep = move.captured ? '×' : '→';
  const promo = move.promotion ? `=${move.promotion.toUpperCase()}` : '';
  return `${pieceLetter}${formatChessSquare(move.from.row, move.from.col)}${sep}${formatChessSquare(
    move.to.row,
    move.to.col
  )}${promo}${suffix}`;
}

export function applyChessMove(
  state: ChessState,
  from: ChessCoord,
  to: ChessCoord,
  promotion?: 'q' | 'r' | 'b' | 'n'
): { state: ChessState; error?: string } {
  if (state.status !== 'playing') {
    return { state, error: '이미 종료된 대국입니다.' };
  }

  const legal = getLegalChessMoves(state.board, state.turn, state.castling, state.enPassant);
  const matching = legal.find(
    (m) =>
      m.from.row === from.row &&
      m.from.col === from.col &&
      m.to.row === to.row &&
      m.to.col === to.col &&
      (m.promotion ? m.promotion === (promotion ?? 'q') : true)
  );

  if (!matching) {
    return { state, error: '규칙상 이동할 수 없는 수입니다.' };
  }

  const movingPiece = state.board[from.row][from.col]!;
  const snapshot: ChessSnapshot = {
    board: cloneBoard(state.board),
    turn: state.turn,
    castling: { ...state.castling },
    enPassant: state.enPassant ? { ...state.enPassant } : null,
    halfMoveClock: state.halfMoveClock,
    positionCounts: { ...state.positionCounts },
    capturedByWhite: [...state.capturedByWhite],
    capturedByBlack: [...state.capturedByBlack],
    lastMove: state.lastMove,
    moveCount: state.moveLog.length,
  };

  const nextBoard = applyRawMove(state.board, matching);
  const nextTurn = opposite(state.turn);
  const nextCastling = updateCastlingRights(state.castling, matching, movingPiece);

  let nextEnPassant: ChessCoord | null = null;
  if (movingPiece.type === 'p' && Math.abs(to.row - from.row) === 2) {
    nextEnPassant = { row: (from.row + to.row) / 2, col: from.col };
  }

  const nextHalfMove =
    movingPiece.type === 'p' || matching.captured ? 0 : state.halfMoveClock + 1;

  const capturedByWhite = [...state.capturedByWhite];
  const capturedByBlack = [...state.capturedByBlack];
  if (matching.captured) {
    if (state.turn === 'w') capturedByWhite.push(matching.captured.type);
    else capturedByBlack.push(matching.captured.type);
  }

  const key = positionKey(nextBoard, nextTurn, nextCastling, nextEnPassant);
  const nextPosCounts = {
    ...state.positionCounts,
    [key]: (state.positionCounts[key] ?? 0) + 1,
  };

  const nextInCheck = isKingInCheck(nextBoard, nextTurn);
  const opponentMoves = getLegalChessMoves(nextBoard, nextTurn, nextCastling, nextEnPassant);

  let status: ChessState['status'] = 'playing';
  let endReason: string | undefined;
  let isCheckmate = false;

  if (opponentMoves.length === 0) {
    if (nextInCheck) {
      isCheckmate = true;
      status = state.turn === 'w' ? 'win' : 'loss';
      endReason = state.turn === 'w' ? '체크메이트! 완벽한 승리입니다.' : '체크메이트로 패배했습니다.';
    } else {
      status = 'draw';
      endReason = '스테일메이트(둘 수 없음) 무승부';
    }
  } else if (isInsufficientMaterial(nextBoard)) {
    status = 'draw';
    endReason = '기물 부족 무승부';
  } else if (nextHalfMove >= 100) {
    status = 'draw';
    endReason = '50수 규칙 무승부';
  } else if (nextPosCounts[key] >= 3) {
    status = 'draw';
    endReason = '동형 반복(3회) 무승부';
  }

  const notation = formatChessNotation(matching, movingPiece, nextInCheck, isCheckmate);
  const logItem: MoveLogItem = {
    turn: state.moveLog.length + 1,
    actor: state.turn === 'w' ? 'player' : 'ai',
    notation,
    detail: isCheckmate ? '체크메이트' : nextInCheck ? '체크!' : matching.isEnPassant ? '앙파상' : undefined,
  };

  return {
    state: {
      ...state,
      board: nextBoard,
      turn: nextTurn,
      castling: nextCastling,
      enPassant: nextEnPassant,
      halfMoveClock: nextHalfMove,
      positionCounts: nextPosCounts,
      capturedByWhite,
      capturedByBlack,
      inCheck: nextInCheck,
      status,
      endReason,
      lastMove: { from, to },
      moveLog: [...state.moveLog, logItem],
      history: [...state.history, snapshot],
    },
  };
}

export function undoChessMove(state: ChessState): ChessState {
  if (state.history.length === 0) return state;
  const stepsToPop = state.turn === 'w' && state.history.length >= 2 ? 2 : 1;
  const targetIndex = Math.max(0, state.history.length - stepsToPop);
  const snap = state.history[targetIndex];
  return {
    ...state,
    board: cloneBoard(snap.board),
    turn: snap.turn,
    castling: { ...snap.castling },
    enPassant: snap.enPassant ? { ...snap.enPassant } : null,
    halfMoveClock: snap.halfMoveClock,
    positionCounts: { ...snap.positionCounts },
    capturedByWhite: [...snap.capturedByWhite],
    capturedByBlack: [...snap.capturedByBlack],
    inCheck: isKingInCheck(snap.board, snap.turn),
    status: 'playing',
    endReason: undefined,
    lastMove: snap.lastMove,
    moveLog: state.moveLog.slice(0, snap.moveCount),
    history: state.history.slice(0, targetIndex),
  };
}

// Piece-square tables from White's perspective (row 0 = top/8th rank, row 7 = bottom/1st rank)
const PST_PAWN = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [10, 10, 20, 30, 30, 20, 10, 10],
  [5, 5, 10, 27, 27, 10, 5, 5],
  [0, 0, 0, 24, 24, 0, 0, 0],
  [5, -5, -10, 0, 0, -10, -5, 5],
  [5, 10, 10, -20, -20, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const PST_KNIGHT = [
  [-50, -40, -30, -30, -30, -30, -40, -50],
  [-40, -20, 0, 0, 0, 0, -20, -40],
  [-30, 0, 10, 15, 15, 10, 0, -30],
  [-30, 5, 15, 20, 20, 15, 5, -30],
  [-30, 0, 15, 20, 20, 15, 0, -30],
  [-30, 5, 10, 15, 15, 10, 5, -30],
  [-40, -20, 0, 5, 5, 0, -20, -40],
  [-50, -40, -30, -30, -30, -30, -40, -50],
];

const PST_BISHOP = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 10, 10, 5, 0, -10],
  [-10, 5, 5, 10, 10, 5, 5, -10],
  [-10, 0, 10, 10, 10, 10, 0, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const PST_ROOK = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, 10, 10, 10, 10, 5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 0, 5, 5, 0, 0, 0],
];

const PST_QUEEN = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 5, 5, 5, 0, -5],
  [0, 0, 5, 5, 5, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

const PST_KING = [
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-30, -40, -40, -50, -50, -40, -40, -30],
  [-20, -30, -30, -40, -40, -30, -30, -20],
  [-10, -20, -20, -20, -20, -20, -20, -10],
  [20, 20, 0, 0, 0, 0, 20, 20],
  [20, 30, 10, 0, 0, 10, 30, 20],
];

const PST: Record<ChessPieceType, number[][]> = {
  p: PST_PAWN,
  n: PST_KNIGHT,
  b: PST_BISHOP,
  r: PST_ROOK,
  q: PST_QUEEN,
  k: PST_KING,
};

// --- Chess AI ---
// A compact search engine on its own fast board representation (64-square
// Int8Array, make/unmake, Zobrist hashing): iterative deepening PVS with a
// transposition table, null-move pruning, late-move reductions, check
// extensions, killer/history ordering and a capture quiescence search.
// The public rules code above is untouched; the engine only reads ChessState.

// Piece codes: white positive, black negative.
const E_P = 1;
const E_N = 2;
const E_B = 3;
const E_R = 4;
const E_Q = 5;
const E_K = 6;

const TYPE_CODE: Record<ChessPieceType, number> = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };
const PROMO_TYPE: ('q' | 'r' | 'b' | 'n' | undefined)[] = [undefined, undefined, 'n', 'b', 'r', 'q'];

const FLAG_EP = 1;
const FLAG_CASTLE = 2;
const FLAG_DOUBLE = 3;

const MATE = 30000;
const MATE_BOUND = MATE - 1000;
const INF = 32000;
const MAX_PLY = 96;
const CONTEMPT = 12;

const encodeMove = (from: number, to: number, promo: number, flag: number) =>
  from | (to << 6) | (promo << 12) | (flag << 15);

// ---------- Precomputed geometry ----------
const KNIGHT_T: number[][] = [];
const KING_T: number[][] = [];
/** RAYS[sq * 8 + dir]: squares along a direction. Dirs 0-3 orthogonal, 4-7 diagonal. */
const RAYS: number[][] = [];
/** PAWN_FROM[color][sq]: squares a pawn of `color` would attack `sq` from. */
const PAWN_FROM: number[][][] = [[], []];
const CHEB = new Uint8Array(64 * 64);
const CENTER_DIST = new Uint8Array(64);
const DIRS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

for (let sq = 0; sq < 64; sq++) {
  const r = sq >> 3;
  const c = sq & 7;
  const kn: number[] = [];
  for (const [dr, dc] of [
    [-2, -1],
    [-2, 1],
    [-1, -2],
    [-1, 2],
    [1, -2],
    [1, 2],
    [2, -1],
    [2, 1],
  ]) {
    if (inBounds(r + dr, c + dc)) kn.push((r + dr) * 8 + c + dc);
  }
  KNIGHT_T.push(kn);
  const kg: number[] = [];
  for (const [dr, dc] of DIRS) if (inBounds(r + dr, c + dc)) kg.push((r + dr) * 8 + c + dc);
  KING_T.push(kg);
  for (const [dr, dc] of DIRS) {
    const ray: number[] = [];
    let nr = r + dr;
    let nc = c + dc;
    while (inBounds(nr, nc)) {
      ray.push(nr * 8 + nc);
      nr += dr;
      nc += dc;
    }
    RAYS.push(ray);
  }
  // A white pawn attacks toward row 0, so it attacks sq from row r + 1.
  const wf: number[] = [];
  const bf: number[] = [];
  for (const dc of [-1, 1]) {
    if (inBounds(r + 1, c + dc)) wf.push((r + 1) * 8 + c + dc);
    if (inBounds(r - 1, c + dc)) bf.push((r - 1) * 8 + c + dc);
  }
  PAWN_FROM[0].push(wf);
  PAWN_FROM[1].push(bf);
  CENTER_DIST[sq] = Math.max(Math.abs(2 * r - 7), Math.abs(2 * c - 7)) >> 1;
  for (let t = 0; t < 64; t++) {
    CHEB[sq * 64 + t] = Math.max(Math.abs(r - (t >> 3)), Math.abs(c - (t & 7)));
  }
}

/** Castling bits: 1 = wK, 2 = wQ, 4 = bK, 8 = bQ. Mask applied for from/to squares. */
const CASTLE_MASK = new Uint8Array(64).fill(15);
CASTLE_MASK[63] = 15 & ~1;
CASTLE_MASK[56] = 15 & ~2;
CASTLE_MASK[60] = 15 & ~3;
CASTLE_MASK[7] = 15 & ~4;
CASTLE_MASK[0] = 15 & ~8;
CASTLE_MASK[4] = 15 & ~12;

// ---------- Zobrist ----------
let seed = 0x9e3779b9 | 0;
const rnd32 = () => {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed | 0;
};
const Z_PIECE_LO = new Int32Array(13 * 64);
const Z_PIECE_HI = new Int32Array(13 * 64);
for (let i = 0; i < 13 * 64; i++) {
  Z_PIECE_LO[i] = rnd32();
  Z_PIECE_HI[i] = rnd32();
}
const Z_CASTLE_LO = new Int32Array(16);
const Z_CASTLE_HI = new Int32Array(16);
for (let i = 0; i < 16; i++) {
  Z_CASTLE_LO[i] = rnd32();
  Z_CASTLE_HI[i] = rnd32();
}
const Z_EP_LO = new Int32Array(8);
const Z_EP_HI = new Int32Array(8);
for (let i = 0; i < 8; i++) {
  Z_EP_LO[i] = rnd32();
  Z_EP_HI[i] = rnd32();
}
const Z_SIDE_LO = rnd32();
const Z_SIDE_HI = rnd32();

// ---------- Evaluation tables ----------
const MG_VAL = [0, 100, 320, 335, 500, 900, 0];
const EG_VAL = [0, 120, 300, 320, 530, 950, 0];
const PHASE_W = [0, 0, 1, 1, 2, 4, 0];

const PST_PAWN_EG = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [80, 80, 80, 80, 80, 80, 80, 80],
  [50, 50, 50, 50, 50, 50, 50, 50],
  [30, 30, 30, 30, 30, 30, 30, 30],
  [15, 15, 15, 15, 15, 15, 15, 15],
  [5, 5, 5, 5, 5, 5, 5, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

/** MG/EG piece-square + material, indexed (code + 6) * 64 + sq, signed for White. */
const MG_T = new Int16Array(13 * 64);
const EG_T = new Int16Array(13 * 64);
{
  const types: ChessPieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
  for (let t = 1; t <= 6; t++) {
    const pst = PST[types[t - 1]];
    for (let sq = 0; sq < 64; sq++) {
      const r = sq >> 3;
      const c = sq & 7;
      for (const color of [0, 1]) {
        const pr = color === 0 ? r : 7 - r;
        let mg = MG_VAL[t] + pst[pr][c];
        let eg = EG_VAL[t];
        if (t === E_P) eg += PST_PAWN_EG[pr][c];
        else if (t === E_K) eg += 30 - 15 * CENTER_DIST[sq] - (CENTER_DIST[sq] === 3 ? 10 : 0);
        else eg += t === E_R ? 0 : pst[pr][c] >> 1;
        if (t === E_K) mg = pst[pr][c];
        const code = color === 0 ? t : -t;
        MG_T[(code + 6) * 64 + sq] = color === 0 ? mg : -mg;
        EG_T[(code + 6) * 64 + sq] = color === 0 ? eg : -eg;
      }
    }
  }
}
const PASSED_MG = [0, 60, 40, 25, 15, 8, 5, 0]; // by row from the pawn's own side (row 1 = 7th rank)
const PASSED_EG = [0, 150, 100, 60, 35, 20, 10, 0];
const KING_ATTACK_W = [0, 0, 2, 2, 3, 5, 0];

// ---------- Engine state ----------
const bd = new Int8Array(64);
let stm = 0; // 0 = white, 1 = black
let castle = 0;
let epSq = -1;
let half = 0;
let hashLo = 0;
let hashHi = 0;
const kingSq = [0, 0];
let ply = 0;

const U_CAP = new Int8Array(MAX_PLY + 8);
const U_CASTLE = new Int8Array(MAX_PLY + 8);
const U_EP = new Int8Array(MAX_PLY + 8);
const U_HALF = new Int16Array(MAX_PLY + 8);
const U_HLO = new Int32Array(MAX_PLY + 8);
const U_HHI = new Int32Array(MAX_PLY + 8);

const HIST_MAX = 1024 + MAX_PLY + 8;
const HIST_LO = new Int32Array(HIST_MAX);
const HIST_HI = new Int32Array(HIST_MAX);
let histCount = 0;

const MOVES = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256));
const SCORES = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(256));
const KILLERS = new Int32Array((MAX_PLY + 8) * 2);
const HISTORY = new Int32Array(2 * 64 * 64);
/** COUNTER[stm * 4096 + prevFrom * 64 + prevTo]: the quiet reply that last refuted that move. */
const COUNTER = new Int32Array(2 * 64 * 64);
/** Move played at each ply (0 = null move), for the countermove heuristic. */
const MOVE_STACK = new Int32Array(MAX_PLY + 8);
/** Quiet moves tried at each ply, for history maluses on a later cutoff. */
const QUIETS = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(64));
const HIST_CAP = 400_000;

/** LMR_TABLE[min(depth, 63) * 64 + min(moveNumber, 63)]: late-move reduction in plies. */
const LMR_TABLE = new Uint8Array(64 * 64);
for (let d = 1; d < 64; d++) {
  for (let n = 1; n < 64; n++) LMR_TABLE[d * 64 + n] = Math.floor(0.5 + (Math.log(d) * Math.log(n)) / 2.25);
}

const TT_BITS = 19;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
let ttKey: Int32Array | null = null;
let ttMove: Int32Array = new Int32Array(0);
let ttScore: Int32Array = new Int32Array(0);
let ttDepth: Int8Array = new Int8Array(0);
let ttFlag: Uint8Array = new Uint8Array(0);
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

let nodes = 0;
let deadline = Infinity;
let stopped = false;
let useQuiescence = true;
let rootColor = 1;
let rootBest = 0;

/** Diagnostics from the last full-strength search (completed depth, nodes, score). */
export const chessSearchInfo = { depth: 0, nodes: 0, score: 0 };

function xorPiece(code: number, sq: number) {
  const i = (code + 6) * 64 + sq;
  hashLo ^= Z_PIECE_LO[i];
  hashHi ^= Z_PIECE_HI[i];
}

function computeHash() {
  hashLo = 0;
  hashHi = 0;
  for (let sq = 0; sq < 64; sq++) if (bd[sq]) xorPiece(bd[sq], sq);
  hashLo ^= Z_CASTLE_LO[castle];
  hashHi ^= Z_CASTLE_HI[castle];
  if (epSq >= 0) {
    hashLo ^= Z_EP_LO[epSq & 7];
    hashHi ^= Z_EP_HI[epSq & 7];
  }
  if (stm === 1) {
    hashLo ^= Z_SIDE_LO;
    hashHi ^= Z_SIDE_HI;
  }
}

function loadPosition(
  board: (ChessPiece | null)[][],
  turn: ChessColor,
  cr: CastlingRights,
  ep: ChessCoord | null,
  halfMove: number
) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      const sq = r * 8 + c;
      if (!p) bd[sq] = 0;
      else {
        bd[sq] = p.color === 'w' ? TYPE_CODE[p.type] : -TYPE_CODE[p.type];
        if (p.type === 'k') kingSq[p.color === 'w' ? 0 : 1] = sq;
      }
    }
  }
  stm = turn === 'w' ? 0 : 1;
  castle = (cr.wK ? 1 : 0) | (cr.wQ ? 2 : 0) | (cr.bK ? 4 : 0) | (cr.bQ ? 8 : 0);
  epSq = ep ? ep.row * 8 + ep.col : -1;
  half = halfMove;
  computeHash();
}

function isAttacked(sq: number, by: number): boolean {
  const s = by === 0 ? 1 : -1;
  const pf = PAWN_FROM[by][sq];
  for (let i = 0; i < pf.length; i++) if (bd[pf[i]] === s * E_P) return true;
  const kn = KNIGHT_T[sq];
  for (let i = 0; i < kn.length; i++) if (bd[kn[i]] === s * E_N) return true;
  const kg = KING_T[sq];
  for (let i = 0; i < kg.length; i++) if (bd[kg[i]] === s * E_K) return true;
  const rq = s * E_R;
  const qq = s * E_Q;
  const bq = s * E_B;
  for (let d = 0; d < 8; d++) {
    const ray = RAYS[sq * 8 + d];
    for (let i = 0; i < ray.length; i++) {
      const p = bd[ray[i]];
      if (p) {
        if (p === qq || p === (d < 4 ? rq : bq)) return true;
        break;
      }
    }
  }
  return false;
}

const inCheckNow = () => isAttacked(kingSq[stm], stm ^ 1);

/** Pseudo-legal moves for the side to move into `list`; returns the count. */
function generateMoves(list: Int32Array, capturesOnly: boolean): number {
  let n = 0;
  const us = stm;
  const s = us === 0 ? 1 : -1;
  for (let from = 0; from < 64; from++) {
    const p = bd[from];
    if (p === 0 || (p > 0) !== (s > 0)) continue;
    const t = p * s;
    const r = from >> 3;
    const c = from & 7;
    if (t === E_P) {
      const dir = us === 0 ? -8 : 8;
      const promoRow = us === 0 ? 0 : 7;
      const to = from + dir;
      const toRow = to >> 3;
      if (bd[to] === 0) {
        if (toRow === promoRow) {
          list[n++] = encodeMove(from, to, E_Q, 0);
          if (!capturesOnly) {
            list[n++] = encodeMove(from, to, E_N, 0);
            list[n++] = encodeMove(from, to, E_R, 0);
            list[n++] = encodeMove(from, to, E_B, 0);
          }
        } else if (!capturesOnly) {
          list[n++] = encodeMove(from, to, 0, 0);
          if (r === (us === 0 ? 6 : 1) && bd[to + dir] === 0) {
            list[n++] = encodeMove(from, to + dir, 0, FLAG_DOUBLE);
          }
        }
      }
      for (let dc = -1; dc <= 1; dc += 2) {
        const nc = c + dc;
        if (nc < 0 || nc > 7) continue;
        const cto = to + dc;
        const target = bd[cto];
        if (target !== 0 && (target > 0) !== (s > 0)) {
          if (toRow === promoRow) {
            list[n++] = encodeMove(from, cto, E_Q, 0);
            if (!capturesOnly) {
              list[n++] = encodeMove(from, cto, E_N, 0);
              list[n++] = encodeMove(from, cto, E_R, 0);
              list[n++] = encodeMove(from, cto, E_B, 0);
            }
          } else list[n++] = encodeMove(from, cto, 0, 0);
        } else if (cto === epSq) {
          list[n++] = encodeMove(from, cto, 0, FLAG_EP);
        }
      }
    } else if (t === E_N || t === E_K) {
      const tab = t === E_N ? KNIGHT_T[from] : KING_T[from];
      for (let i = 0; i < tab.length; i++) {
        const to = tab[i];
        const target = bd[to];
        if (target === 0) {
          if (!capturesOnly) list[n++] = encodeMove(from, to, 0, 0);
        } else if ((target > 0) !== (s > 0)) list[n++] = encodeMove(from, to, 0, 0);
      }
      if (t === E_K && !capturesOnly) {
        const home = us === 0 ? 60 : 4;
        const kBit = us === 0 ? 1 : 4;
        const qBit = us === 0 ? 2 : 8;
        if (from === home && castle & (kBit | qBit) && !isAttacked(home, us ^ 1)) {
          if (
            castle & kBit &&
            bd[home + 3] === s * E_R &&
            bd[home + 1] === 0 &&
            bd[home + 2] === 0 &&
            !isAttacked(home + 1, us ^ 1) &&
            !isAttacked(home + 2, us ^ 1)
          ) {
            list[n++] = encodeMove(from, home + 2, 0, FLAG_CASTLE);
          }
          if (
            castle & qBit &&
            bd[home - 4] === s * E_R &&
            bd[home - 1] === 0 &&
            bd[home - 2] === 0 &&
            bd[home - 3] === 0 &&
            !isAttacked(home - 1, us ^ 1) &&
            !isAttacked(home - 2, us ^ 1)
          ) {
            list[n++] = encodeMove(from, home - 2, 0, FLAG_CASTLE);
          }
        }
      }
    } else {
      const dStart = t === E_B ? 4 : 0;
      const dEnd = t === E_R ? 4 : 8;
      for (let d = dStart; d < dEnd; d++) {
        const ray = RAYS[from * 8 + d];
        for (let i = 0; i < ray.length; i++) {
          const to = ray[i];
          const target = bd[to];
          if (target === 0) {
            if (!capturesOnly) list[n++] = encodeMove(from, to, 0, 0);
          } else {
            if ((target > 0) !== (s > 0)) list[n++] = encodeMove(from, to, 0, 0);
            break;
          }
        }
      }
    }
  }
  return n;
}

/** Makes a pseudo-legal move; returns false (and leaves the position unchanged) if illegal. */
function makeMove(m: number): boolean {
  const from = m & 63;
  const to = (m >> 6) & 63;
  const promo = (m >> 12) & 7;
  const flag = (m >> 15) & 3;
  const us = stm;
  const s = us === 0 ? 1 : -1;
  const pc = bd[from];
  const capSq = flag === FLAG_EP ? (us === 0 ? to + 8 : to - 8) : to;
  const cap = bd[capSq];

  HIST_LO[histCount] = hashLo;
  HIST_HI[histCount] = hashHi;
  histCount++;
  U_CAP[ply] = cap;
  U_CASTLE[ply] = castle;
  U_EP[ply] = epSq;
  U_HALF[ply] = half;
  U_HLO[ply] = hashLo;
  MOVE_STACK[ply] = m;
  U_HHI[ply] = hashHi;

  xorPiece(pc, from);
  bd[from] = 0;
  if (cap !== 0) {
    xorPiece(cap, capSq);
    bd[capSq] = 0;
  }
  const placed = promo ? promo * s : pc;
  bd[to] = placed;
  xorPiece(placed, to);
  if (flag === FLAG_CASTLE) {
    const rFrom = to > from ? from + 3 : from - 4;
    const rTo = to > from ? from + 1 : from - 1;
    const rook = bd[rFrom];
    bd[rFrom] = 0;
    xorPiece(rook, rFrom);
    bd[rTo] = rook;
    xorPiece(rook, rTo);
  }
  if (pc * s === E_K) kingSq[us] = to;

  if (epSq >= 0) {
    hashLo ^= Z_EP_LO[epSq & 7];
    hashHi ^= Z_EP_HI[epSq & 7];
  }
  epSq = flag === FLAG_DOUBLE ? (from + to) >> 1 : -1;
  if (epSq >= 0) {
    hashLo ^= Z_EP_LO[epSq & 7];
    hashHi ^= Z_EP_HI[epSq & 7];
  }
  hashLo ^= Z_CASTLE_LO[castle];
  hashHi ^= Z_CASTLE_HI[castle];
  castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
  if (pc * s === E_K) castle &= us === 0 ? ~3 : ~12;
  hashLo ^= Z_CASTLE_LO[castle];
  hashHi ^= Z_CASTLE_HI[castle];
  half = pc * s === E_P || cap !== 0 ? 0 : half + 1;
  stm ^= 1;
  hashLo ^= Z_SIDE_LO;
  hashHi ^= Z_SIDE_HI;
  ply++;
  if (isAttacked(kingSq[us], stm)) {
    unmakeMove(m);
    return false;
  }
  return true;
}

function unmakeMove(m: number) {
  ply--;
  stm ^= 1;
  const us = stm;
  const s = us === 0 ? 1 : -1;
  const from = m & 63;
  const to = (m >> 6) & 63;
  const promo = (m >> 12) & 7;
  const flag = (m >> 15) & 3;
  const pc = promo ? E_P * s : bd[to];
  bd[from] = pc;
  bd[to] = 0;
  const cap = U_CAP[ply];
  if (cap !== 0) bd[flag === FLAG_EP ? (us === 0 ? to + 8 : to - 8) : to] = cap;
  if (flag === FLAG_CASTLE) {
    const rFrom = to > from ? from + 3 : from - 4;
    const rTo = to > from ? from + 1 : from - 1;
    bd[rFrom] = bd[rTo];
    bd[rTo] = 0;
  }
  if (pc * s === E_K) kingSq[us] = from;
  castle = U_CASTLE[ply];
  epSq = U_EP[ply];
  half = U_HALF[ply];
  hashLo = U_HLO[ply];
  hashHi = U_HHI[ply];
  histCount--;
}

function makeNull() {
  HIST_LO[histCount] = hashLo;
  HIST_HI[histCount] = hashHi;
  histCount++;
  U_EP[ply] = epSq;
  U_HALF[ply] = half;
  U_HLO[ply] = hashLo;
  U_HHI[ply] = hashHi;
  if (epSq >= 0) {
    hashLo ^= Z_EP_LO[epSq & 7];
    hashHi ^= Z_EP_HI[epSq & 7];
  }
  epSq = -1;
  half++;
  stm ^= 1;
  hashLo ^= Z_SIDE_LO;
  hashHi ^= Z_SIDE_HI;
  ply++;
}

function unmakeNull() {
  ply--;
  stm ^= 1;
  epSq = U_EP[ply];
  half = U_HALF[ply];
  hashLo = U_HLO[ply];
  hashHi = U_HHI[ply];
  histCount--;
}

function isRepetition(): boolean {
  const stop = Math.max(0, histCount - half);
  for (let i = histCount - 2; i >= stop; i -= 2) {
    if (HIST_LO[i] === hashLo && HIST_HI[i] === hashHi) return true;
  }
  return false;
}

const drawScore = () => (stm === rootColor ? -CONTEMPT : CONTEMPT);

function hasNonPawnMaterial(color: number): boolean {
  const s = color === 0 ? 1 : -1;
  for (let sq = 0; sq < 64; sq++) {
    const t = bd[sq] * s;
    if (t >= E_N && t <= E_Q) return true;
  }
  return false;
}

// Scratch arrays for evaluation.
const W_PAWNS = new Int8Array(8);
const B_PAWNS = new Int8Array(8);
const W_MAXROW = new Int8Array(8); // most backward white pawn (largest row)
const B_MINROW = new Int8Array(8); // most backward black pawn (smallest row)
const W_MINROW = new Int8Array(8); // most advanced white pawn
const B_MAXROW = new Int8Array(8); // most advanced black pawn

function kingDanger(units: number, hasQueen: boolean): number {
  const v = Math.min(450, (units * units) >> 1);
  return hasQueen ? v : v >> 1;
}

function kingShield(kSq: number, white: boolean): number {
  const kr = kSq >> 3;
  const kc = kSq & 7;
  if (white ? kr < 6 : kr > 1) return -20; // king left its back ranks
  let pen = 0;
  const dir = white ? -1 : 1;
  const own = white ? E_P : -E_P;
  for (let f = Math.max(0, kc - 1); f <= Math.min(7, kc + 1); f++) {
    const p1 = bd[(kr + dir) * 8 + f];
    const r2 = kr + 2 * dir;
    const p2 = r2 >= 0 && r2 < 8 ? bd[r2 * 8 + f] : 0;
    if (p1 === own) continue;
    pen += p2 === own ? 10 : 25;
    if ((white ? W_PAWNS[f] : B_PAWNS[f]) === 0) pen += 10; // open file at the king
  }
  return -pen;
}

// Small cache of static evaluations (positions recur through transpositions and re-searches).
const EVAL_BITS = 16;
const EVAL_MASK = (1 << EVAL_BITS) - 1;
const EVAL_KEY = new Int32Array(1 << EVAL_BITS);
const EVAL_LO = new Int32Array(1 << EVAL_BITS);
const EVAL_VAL = new Int32Array(1 << EVAL_BITS);

/** Static evaluation in centipawns from the side to move's point of view. */
function evaluate(): number {
  const ei = hashLo & EVAL_MASK;
  if (EVAL_KEY[ei] === hashHi && EVAL_LO[ei] === hashLo) return EVAL_VAL[ei];
  const v = evaluateFull();
  EVAL_KEY[ei] = hashHi;
  EVAL_LO[ei] = hashLo;
  EVAL_VAL[ei] = v;
  return v;
}

function evaluateFull(): number {
  let mg = 0;
  let eg = 0;
  let phase = 0;
  W_PAWNS.fill(0);
  B_PAWNS.fill(0);
  W_MAXROW.fill(-1);
  B_MINROW.fill(8);
  W_MINROW.fill(8);
  B_MAXROW.fill(-1);
  let wBishops = 0;
  let bBishops = 0;
  let wMat = 0;
  let bMat = 0;
  let wPawnCount = 0;
  let bPawnCount = 0;
  let wQueens = 0;
  let bQueens = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = bd[sq];
    if (p === 0) continue;
    const i = (p + 6) * 64 + sq;
    mg += MG_T[i];
    eg += EG_T[i];
    const t = p > 0 ? p : -p;
    phase += PHASE_W[t];
    const r = sq >> 3;
    const c = sq & 7;
    if (p > 0) {
      if (t === E_P) {
        W_PAWNS[c]++;
        wPawnCount++;
        if (r > W_MAXROW[c]) W_MAXROW[c] = r;
        if (r < W_MINROW[c]) W_MINROW[c] = r;
      } else if (t !== E_K) {
        wMat += MG_VAL[t];
        if (t === E_B) wBishops++;
        else if (t === E_Q) wQueens++;
      }
    } else {
      if (t === E_P) {
        B_PAWNS[c]++;
        bPawnCount++;
        if (r < B_MINROW[c]) B_MINROW[c] = r;
        if (r > B_MAXROW[c]) B_MAXROW[c] = r;
      } else if (t !== E_K) {
        bMat += MG_VAL[t];
        if (t === E_B) bBishops++;
        else if (t === E_Q) bQueens++;
      }
    }
  }

  const wk = kingSq[0];
  const bk = kingSq[1];
  let wAttack = 0; // white pressure on the black king zone
  let bAttack = 0;

  // Second pass: pawn structure, mobility, rooks, king attack.
  for (let sq = 0; sq < 64; sq++) {
    const p = bd[sq];
    if (p === 0) continue;
    const r = sq >> 3;
    const c = sq & 7;
    const white = p > 0;
    const t = white ? p : -p;
    if (t === E_P) {
      let isolated = true;
      if (c > 0 && (white ? W_PAWNS[c - 1] : B_PAWNS[c - 1]) > 0) isolated = false;
      if (c < 7 && (white ? W_PAWNS[c + 1] : B_PAWNS[c + 1]) > 0) isolated = false;
      let v_mg = 0;
      let v_eg = 0;
      if (isolated) {
        v_mg -= 12;
        v_eg -= 15;
      }
      if (white) {
        if (W_MINROW[c] < r) {
          // doubled (a friendly pawn ahead on the file)
          v_mg -= 12;
          v_eg -= 20;
        }
        let passed = true;
        for (let f = Math.max(0, c - 1); f <= Math.min(7, c + 1); f++) {
          if (B_MINROW[f] < r) {
            passed = false;
            break;
          }
        }
        if (passed && W_MINROW[c] === r) {
          v_mg += PASSED_MG[r];
          let bonus = PASSED_EG[r];
          if (bd[sq - 8] !== 0) bonus >>= 1;
          // King proximity in the endgame.
          bonus += 5 * CHEB[bk * 64 + (sq - 8)] - 2 * CHEB[wk * 64 + (sq - 8)];
          v_eg += bonus;
        }
        mg += v_mg;
        eg += v_eg;
      } else {
        if (B_MAXROW[c] > r) {
          v_mg -= 12;
          v_eg -= 20;
        }
        let passed = true;
        for (let f = Math.max(0, c - 1); f <= Math.min(7, c + 1); f++) {
          if (W_MAXROW[f] > r) {
            passed = false;
            break;
          }
        }
        if (passed && B_MAXROW[c] === r) {
          v_mg += PASSED_MG[7 - r];
          let bonus = PASSED_EG[7 - r];
          if (bd[sq + 8] !== 0) bonus >>= 1;
          bonus += 5 * CHEB[wk * 64 + (sq + 8)] - 2 * CHEB[bk * 64 + (sq + 8)];
          v_eg += bonus;
        }
        mg -= v_mg;
        eg -= v_eg;
      }
      continue;
    }
    if (t === E_K) continue;

    const enemyKing = white ? bk : wk;
    let mob = 0;
    let zone = 0;
    if (t === E_N) {
      const tab = KNIGHT_T[sq];
      for (let i = 0; i < tab.length; i++) {
        const to = tab[i];
        const q = bd[to];
        if (q === 0 || (q > 0) !== white) mob++;
        if (CHEB[enemyKing * 64 + to] <= 1) zone++;
      }
      const v = 4 * (mob - 4);
      mg += white ? v : -v;
      eg += white ? v : -v;
    } else {
      const dStart = t === E_B ? 4 : 0;
      const dEnd = t === E_R ? 4 : 8;
      for (let d = dStart; d < dEnd; d++) {
        const ray = RAYS[sq * 8 + d];
        for (let i = 0; i < ray.length; i++) {
          const to = ray[i];
          const q = bd[to];
          if (CHEB[enemyKing * 64 + to] <= 1) zone++;
          if (q === 0) mob++;
          else {
            if ((q > 0) !== white) mob++;
            break;
          }
        }
      }
      let vm = 0;
      let ve = 0;
      if (t === E_B) {
        vm = 5 * (mob - 6);
        ve = 5 * (mob - 6);
      } else if (t === E_R) {
        vm = 2 * (mob - 7);
        ve = 4 * (mob - 7);
        const own = white ? W_PAWNS[c] : B_PAWNS[c];
        const opp = white ? B_PAWNS[c] : W_PAWNS[c];
        if (own === 0) {
          vm += opp === 0 ? 22 : 10;
          ve += opp === 0 ? 10 : 5;
        }
        // Rook on the 7th rank.
        if ((white && r === 1) || (!white && r === 6)) {
          vm += 10;
          ve += 20;
        }
      } else {
        vm = mob - 14;
        ve = 2 * (mob - 14);
      }
      mg += white ? vm : -vm;
      eg += white ? ve : -ve;
    }
    if (zone > 0) {
      if (white) wAttack += zone * KING_ATTACK_W[t];
      else bAttack += zone * KING_ATTACK_W[t];
    }
  }

  // King safety (middlegame): attack pressure and pawn shield.
  mg += kingDanger(wAttack, wQueens > 0) - kingDanger(bAttack, bQueens > 0);
  mg += kingShield(wk, true) - kingShield(bk, false);

  if (wBishops >= 2) {
    mg += 30;
    eg += 50;
  }
  if (bBishops >= 2) {
    mg -= 30;
    eg -= 50;
  }

  if (phase > 24) phase = 24;
  let score = ((mg * phase + eg * (24 - phase)) / 24) | 0;

  // Drawish material: the stronger side has no pawns and only a small edge.
  if (score > 0 && wPawnCount === 0 && wMat - bMat < 400) score >>= 2;
  else if (score < 0 && bPawnCount === 0 && bMat - wMat < 400) score = -(-score >> 2);

  // Mop-up: drive a bare king to the edge and bring the own king closer.
  if (bMat === 0 && bPawnCount === 0 && wMat >= 500) {
    score += 30 * CENTER_DIST[bk] + 8 * (7 - CHEB[wk * 64 + bk]);
  } else if (wMat === 0 && wPawnCount === 0 && bMat >= 500) {
    score -= 30 * CENTER_DIST[wk] + 8 * (7 - CHEB[wk * 64 + bk]);
  }

  score += stm === 0 ? 10 : -10; // tempo
  return stm === 0 ? score : -score;
}

// ---------- Static exchange evaluation ----------
const SEE_VAL = [0, 100, 320, 330, 500, 900, 20000];
const SEE_GAIN = new Int32Array(40);
const SEE_SQ = new Int8Array(40);
const SEE_PC = new Int8Array(40);

/** Square of the least valuable piece of `by` attacking `sq` on the current board, or -1. */
function leastAttacker(sq: number, by: number): number {
  const s = by === 0 ? 1 : -1;
  const pf = PAWN_FROM[by][sq];
  for (let i = 0; i < pf.length; i++) if (bd[pf[i]] === s * E_P) return pf[i];
  const kn = KNIGHT_T[sq];
  for (let i = 0; i < kn.length; i++) if (bd[kn[i]] === s * E_N) return kn[i];
  let best = -1;
  let bestT = 7;
  for (let d = 0; d < 8; d++) {
    const ray = RAYS[sq * 8 + d];
    for (let i = 0; i < ray.length; i++) {
      const p = bd[ray[i]];
      if (p === 0) continue;
      const t = p * s;
      if (t > 0 && t < bestT && (t === E_Q || t === (d < 4 ? E_R : E_B))) {
        best = ray[i];
        bestT = t;
      }
      break;
    }
  }
  if (best >= 0) return best;
  const kg = KING_T[sq];
  for (let i = 0; i < kg.length; i++) if (bd[kg[i]] === s * E_K) return kg[i];
  return -1;
}

/** Material outcome (centipawns, for the mover) of the capture sequence started by `m`. */
function see(m: number): number {
  const from = m & 63;
  const to = (m >> 6) & 63;
  const flag = (m >> 15) & 3;
  let removed = 0;
  let epCap = -1;
  let gainD = 0;
  SEE_GAIN[0] = flag === FLAG_EP ? SEE_VAL[E_P] : SEE_VAL[Math.abs(bd[to])];
  if (flag === FLAG_EP) {
    epCap = stm === 0 ? to + 8 : to - 8;
    SEE_PC[39] = bd[epCap];
    bd[epCap] = 0;
  }
  let attackerVal = SEE_VAL[Math.abs(bd[from])];
  SEE_SQ[removed] = from;
  SEE_PC[removed++] = bd[from];
  bd[from] = 0;
  let side = stm ^ 1;
  for (;;) {
    gainD++;
    SEE_GAIN[gainD] = attackerVal - SEE_GAIN[gainD - 1];
    if (Math.max(-SEE_GAIN[gainD - 1], SEE_GAIN[gainD]) < 0 || gainD >= 36) break;
    const a = leastAttacker(to, side);
    if (a < 0) break;
    attackerVal = SEE_VAL[Math.abs(bd[a])];
    SEE_SQ[removed] = a;
    SEE_PC[removed++] = bd[a];
    bd[a] = 0;
    side ^= 1;
  }
  while (--gainD) SEE_GAIN[gainD - 1] = -Math.max(-SEE_GAIN[gainD - 1], SEE_GAIN[gainD]);
  for (let i = removed - 1; i >= 0; i--) bd[SEE_SQ[i]] = SEE_PC[i];
  if (epCap >= 0) bd[epCap] = SEE_PC[39];
  return SEE_GAIN[0];
}

/** True when the capture `m` does not lose material (cheap when the victim is worth more). */
function seeNonNegative(m: number): boolean {
  const to = (m >> 6) & 63;
  const victim = ((m >> 15) & 3) === FLAG_EP ? E_P : Math.abs(bd[to]);
  const attacker = Math.abs(bd[m & 63]);
  if (SEE_VAL[victim] >= SEE_VAL[attacker]) return true;
  return see(m) >= 0;
}

function scoreMoves(list: Int32Array, scores: Int32Array, n: number, ttM: number) {
  const k1 = KILLERS[ply * 2];
  const k2 = KILLERS[ply * 2 + 1];
  const hBase = stm * 4096;
  const prev = ply > 0 ? MOVE_STACK[ply - 1] : 0;
  const cm = prev ? COUNTER[hBase + (prev & 4095)] : 0;
  for (let i = 0; i < n; i++) {
    const m = list[i];
    if (m === ttM) {
      scores[i] = 2_000_000;
      continue;
    }
    const from = m & 63;
    const to = (m >> 6) & 63;
    const promo = (m >> 12) & 7;
    const flag = (m >> 15) & 3;
    const victim = flag === FLAG_EP ? E_P : Math.abs(bd[to]);
    if (victim || promo === E_Q) {
      const attacker = Math.abs(bd[from]);
      const mvv = victim * 100 - attacker + (promo === E_Q ? 800 : 0);
      // Losing captures go after the quiet moves.
      scores[i] = promo === E_Q || seeNonNegative(m) ? 1_000_000 + mvv : -500_000 + mvv;
    } else if (promo) {
      scores[i] = -600_000; // under-promotions last
    } else if (m === k1) scores[i] = 900_000;
    else if (m === k2) scores[i] = 800_000;
    else if (m === cm) scores[i] = 700_000;
    else scores[i] = HISTORY[hBase + from * 64 + to];
  }
}

/** Moves the best-scored remaining move to index i and returns it. */
function pickMove(list: Int32Array, scores: Int32Array, n: number, i: number): number {
  let best = i;
  for (let j = i + 1; j < n; j++) if (scores[j] > scores[best]) best = j;
  if (best !== i) {
    const tm = list[i];
    list[i] = list[best];
    list[best] = tm;
    const ts = scores[i];
    scores[i] = scores[best];
    scores[best] = ts;
  }
  return list[i];
}

function checkTime() {
  if ((++nodes & 1023) === 0 && Date.now() > deadline) stopped = true;
}

function quiescence(alpha: number, beta: number, qply: number): number {
  checkTime();
  if (stopped) return 0;
  if (ply >= MAX_PLY) return evaluate();
  // Any stored search result for this position is at least as deep as a capture search.
  if (beta - alpha === 1 && ttKey) {
    const tti = hashLo & TT_MASK;
    if (ttKey[tti] === hashHi && ttFlag[tti] !== 0) {
      let sc = ttScore[tti];
      if (sc > MATE_BOUND) sc -= ply;
      else if (sc < -MATE_BOUND) sc += ply;
      const f = ttFlag[tti];
      if (f === TT_EXACT || (f === TT_LOWER && sc >= beta) || (f === TT_UPPER && sc <= alpha)) return sc;
    }
  }
  const inCheck = qply < 3 && inCheckNow();
  let best = -INF;
  let stand = 0;
  if (!inCheck) {
    stand = evaluate();
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    best = stand;
  }
  const list = MOVES[ply];
  const scores = SCORES[ply];
  const n = generateMoves(list, !inCheck);
  scoreMoves(list, scores, n, 0);
  let legal = 0;
  for (let i = 0; i < n; i++) {
    const m = pickMove(list, scores, n, i);
    if (!inCheck) {
      // Captures that lose material by SEE are not worth searching here (sorted last).
      if (scores[i] < 0) break;
      const to = (m >> 6) & 63;
      const promo = (m >> 12) & 7;
      const victim = ((m >> 15) & 3) === FLAG_EP ? E_P : Math.abs(bd[to]);
      // Delta pruning: even winning this piece cannot lift the score to alpha.
      if (!promo && stand + MG_VAL[victim] + 200 < alpha) continue;
    }
    if (!makeMove(m)) continue;
    legal++;
    const score = -quiescence(-beta, -alpha, qply + 1);
    unmakeMove(m);
    if (stopped) return 0;
    if (score > best) {
      best = score;
      if (score > alpha) {
        alpha = score;
        if (score >= beta) return score;
      }
    }
  }
  if (inCheck && legal === 0) return -MATE + ply;
  return best;
}

function search(depth: number, alpha: number, beta: number, allowNull: boolean): number {
  checkTime();
  if (stopped) return 0;
  const isRoot = ply === 0;
  const pvNode = beta - alpha > 1;
  if (!isRoot) {
    if (half >= 100 || isRepetition()) return drawScore();
    // Mate distance pruning.
    const mAlpha = Math.max(alpha, -MATE + ply);
    const mBeta = Math.min(beta, MATE - ply - 1);
    if (mAlpha >= mBeta) return mAlpha;
  }
  if (ply >= MAX_PLY) return evaluate();
  const inCheck = inCheckNow();
  if (inCheck) depth++;
  if (depth <= 0) return useQuiescence ? quiescence(alpha, beta, 0) : evaluate();

  // Transposition table probe.
  const tti = hashLo & TT_MASK;
  let ttM = 0;
  if (ttKey && ttKey[tti] === hashHi) {
    ttM = ttMove[tti];
    if (!isRoot && !pvNode && ttDepth[tti] >= depth) {
      let sc = ttScore[tti];
      if (sc > MATE_BOUND) sc -= ply;
      else if (sc < -MATE_BOUND) sc += ply;
      const f = ttFlag[tti];
      if (f === TT_EXACT || (f === TT_LOWER && sc >= beta) || (f === TT_UPPER && sc <= alpha)) {
        return sc;
      }
    }
  }

  let staticEval = -INF;
  if (!inCheck && !pvNode) {
    staticEval = evaluate();
    // Reverse futility pruning.
    if (depth <= 3 && staticEval - 110 * depth >= beta && Math.abs(beta) < MATE_BOUND) return staticEval;
    // Null-move pruning.
    if (allowNull && depth >= 3 && staticEval >= beta && hasNonPawnMaterial(stm)) {
      const R = 2 + (depth >= 7 ? 1 : 0) + Math.min(1, ((staticEval - beta) / 200) | 0);
      MOVE_STACK[ply] = 0;
      makeNull();
      const sc = -search(depth - 1 - R, -beta, -beta + 1, false);
      unmakeNull();
      if (stopped) return 0;
      if (sc >= beta) return sc >= MATE_BOUND ? beta : sc;
    }
  }
  // No hash move in a PV node: search a little shallower (internal iterative reduction).
  if (pvNode && !ttM && depth >= 5) depth--;

  const list = MOVES[ply];
  const scores = SCORES[ply];
  const quietsTried = QUIETS[ply];
  let nQuiets = 0;
  const n = generateMoves(list, false);
  scoreMoves(list, scores, n, ttM);
  const origAlpha = alpha;
  let best = -INF;
  let bestMove = 0;
  let legal = 0;
  const hBase = stm * 4096;
  // Futility: at the last plies, quiet moves cannot lift a hopeless static score.
  const futile =
    !pvNode && !inCheck && depth <= 3 && Math.abs(alpha) < MATE_BOUND && staticEval + 90 + 110 * depth <= alpha;
  const lmpLimit = !pvNode && !inCheck && depth <= 4 ? 3 + depth * depth : 999;
  for (let i = 0; i < n; i++) {
    const m = pickMove(list, scores, n, i);
    const quiet = bd[(m >> 6) & 63] === 0 && ((m >> 12) & 7) === 0 && ((m >> 15) & 3) !== FLAG_EP;
    const sc0 = scores[i];
    const isKiller = sc0 === 900_000 || sc0 === 800_000 || sc0 === 700_000;
    if (!makeMove(m)) continue;
    legal++;
    const givesCheck = inCheckNow();
    if (legal > 1 && quiet && !givesCheck && best > -MATE_BOUND) {
      if (futile || nQuiets >= lmpLimit) {
        unmakeMove(m);
        continue;
      }
    }
    if (quiet && nQuiets < 64) quietsTried[nQuiets++] = m;
    let score: number;
    if (legal === 1) {
      score = -search(depth - 1, -beta, -alpha, true);
    } else {
      let red = 0;
      if (depth >= 3 && legal > 2 && quiet && !inCheck && !givesCheck) {
        red = LMR_TABLE[Math.min(depth, 63) * 64 + Math.min(legal, 63)];
        if (pvNode) red--;
        if (isKiller) red--;
        const h = HISTORY[hBase + (m & 4095)];
        if (h > 20_000) red--;
        else if (h < 0) red++;
        if (red < 0) red = 0;
        if (red > depth - 2) red = depth - 2;
      }
      score = -search(depth - 1 - red, -alpha - 1, -alpha, true);
      if (score > alpha && red > 0) score = -search(depth - 1, -alpha - 1, -alpha, true);
      if (score > alpha && score < beta) score = -search(depth - 1, -beta, -alpha, true);
    }
    unmakeMove(m);
    if (stopped) return 0;
    if (score > best) {
      best = score;
      bestMove = m;
      if (score > alpha) {
        alpha = score;
        if (isRoot) rootBest = m;
        if (score >= beta) {
          if (quiet) {
            if (KILLERS[ply * 2] !== m) {
              KILLERS[ply * 2 + 1] = KILLERS[ply * 2];
              KILLERS[ply * 2] = m;
            }
            const bonus = depth * depth;
            const hi = hBase + (m & 4095);
            HISTORY[hi] = Math.min(HIST_CAP, HISTORY[hi] + bonus);
            for (let q = 0; q < nQuiets; q++) {
              const qm = quietsTried[q];
              if (qm === m) continue;
              const qi = hBase + (qm & 4095);
              HISTORY[qi] = Math.max(-HIST_CAP, HISTORY[qi] - bonus);
            }
            const prev = ply > 0 ? MOVE_STACK[ply - 1] : 0;
            if (prev) COUNTER[hBase + (prev & 4095)] = m;
          }
          break;
        }
      }
    }
  }
  if (legal === 0) return inCheck ? -MATE + ply : drawScore();

  if (ttKey) {
    const flag = best >= beta ? TT_LOWER : best > origAlpha ? TT_EXACT : TT_UPPER;
    if (ttKey[tti] !== hashHi || ttDepth[tti] <= depth || flag === TT_EXACT) {
      let sc = best;
      if (sc > MATE_BOUND) sc += ply;
      else if (sc < -MATE_BOUND) sc -= ply;
      ttKey[tti] = hashHi;
      ttMove[tti] = bestMove;
      ttScore[tti] = sc;
      ttDepth[tti] = depth;
      ttFlag[tti] = flag;
    }
  }
  return best;
}

function ensureTT() {
  if (!ttKey) {
    ttKey = new Int32Array(TT_SIZE);
    ttMove = new Int32Array(TT_SIZE);
    ttScore = new Int32Array(TT_SIZE);
    ttDepth = new Int8Array(TT_SIZE);
    ttFlag = new Uint8Array(TT_SIZE);
  }
}

function prepareSearch(state: ChessState) {
  ensureTT();
  ply = 0;
  nodes = 0;
  stopped = false;
  KILLERS.fill(0);
  for (let i = 0; i < HISTORY.length; i++) HISTORY[i] >>= 3;
  // Game history for repetition detection (positions since the last irreversible move).
  histCount = 0;
  const hist = state.history ?? [];
  const take = Math.min(hist.length, state.halfMoveClock, 1024);
  for (let i = hist.length - take; i < hist.length; i++) {
    const snap = hist[i];
    loadPosition(snap.board, snap.turn, snap.castling, snap.enPassant, 0);
    HIST_LO[histCount] = hashLo;
    HIST_HI[histCount] = hashHi;
    histCount++;
  }
  loadPosition(state.board, state.turn, state.castling, state.enPassant, state.halfMoveClock);
  rootColor = stm;
}

function toChessMove(m: number, legal: ChessMove[]): ChessMove | null {
  const from = m & 63;
  const to = (m >> 6) & 63;
  const promo = PROMO_TYPE[(m >> 12) & 7];
  return (
    legal.find(
      (x) =>
        x.from.row === from >> 3 &&
        x.from.col === (from & 7) &&
        x.to.row === to >> 3 &&
        x.to.col === (to & 7) &&
        x.promotion === promo
    ) ?? null
  );
}

/** Legal root moves in the internal encoding. */
function rootMoves(): number[] {
  const list = MOVES[0];
  const n = generateMoves(list, false);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const m = list[i];
    const promo = (m >> 12) & 7;
    if (promo === E_R || promo === E_B) continue;
    if (makeMove(m)) {
      unmakeMove(m);
      out.push(m);
    }
  }
  return out;
}

export function computeChessAIMove(state: ChessState): ChessMove | null {
  if (state.status !== 'playing' || state.turn !== 'b') return null;
  const legal = getLegalChessMoves(state.board, 'b', state.castling, state.enPassant);
  if (legal.length === 0) return null;

  const profile = chessAIProfile(state.rank ?? CHESS_DEFAULT_LEVEL);

  // Careless move (low levels)
  if (Math.random() < profile.blunder) {
    const pool = legal.filter((m) => !m.promotion || m.promotion === 'q');
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const start = Date.now();
  deadline = start + profile.timeMs;
  useQuiescence = profile.quiescence;
  prepareSearch(state);
  const moves = rootMoves();
  if (moves.length === 0) return legal[0];
  if (moves.length === 1) return toChessMove(moves[0], legal) ?? legal[0];

  const maxDepth = Math.min(profile.depth, MAX_PLY - 8);
  // A little opening variety at full strength: choose among near-equal moves early on.
  const opening = (state.moveLog?.length ?? 0) < 8;
  const noise = profile.noise;
  const tolerance = profile.pool > 1 ? profile.tolerance : opening ? 12 : 0;
  const pool = profile.pool > 1 ? profile.pool : opening ? 3 : 1;
  const multi = noise > 0 || pool > 1;

  if (!multi) {
    // Iterative deepening with aspiration windows; root move order comes from the TT.
    let bestMove = moves[0];
    let prevScore = 0;
    for (let d = 1; d <= maxDepth; d++) {
      rootBest = 0;
      let delta = 40;
      let lo = d >= 4 ? prevScore - delta : -INF;
      let hi = d >= 4 ? prevScore + delta : INF;
      let score = 0;
      for (;;) {
        score = search(d, lo, hi, false);
        if (stopped) break;
        if (score > lo && score < hi) break;
        delta *= 4;
        if (score <= lo) lo = delta > 1000 ? -INF : prevScore - delta;
        else hi = delta > 1000 ? INF : prevScore + delta;
      }
      // A move that raised alpha at the root was fully searched, so it is usable even if
      // this iteration was cut short.
      if (rootBest) bestMove = rootBest;
      if (stopped) break;
      prevScore = score;
      chessSearchInfo.depth = d;
      chessSearchInfo.score = score;
      if (Math.abs(score) > MATE_BOUND && d >= 6) break;
      if (Date.now() - start > profile.timeMs * 0.5) break;
    }
    chessSearchInfo.nodes = nodes;
    return toChessMove(bestMove, legal) ?? legal[0];
  }

  // Multi-move mode: score every root move (only those near the best need exact values),
  // then sample with noise among the top few.
  const margin = 2 * noise + tolerance + 1;
  let order = moves.slice();
  let final: { m: number; s: number }[] = [];
  for (let d = 1; d <= maxDepth; d++) {
    const cur: { m: number; s: number }[] = [];
    let best = -INF;
    for (const m of order) {
      makeMove(m);
      const lo = best === -INF ? -INF : best - margin;
      const s = -search(d - 1, -INF, -lo, true);
      unmakeMove(m);
      if (stopped) break;
      cur.push({ m, s });
      if (s > best) best = s;
    }
    if (stopped) {
      if (final.length === 0) final = cur;
      break;
    }
    cur.sort((a, b) => b.s - a.s);
    final = cur;
    order = cur.map((x) => x.m);
    if (cur[0].s > MATE_BOUND && d >= 4) break; // forced mate found
    if (Date.now() - start > profile.timeMs * 0.5) break;
  }
  if (final.length === 0) return toChessMove(order[0], legal) ?? legal[0];
  const noisy = final.map((x) => ({
    m: x.m,
    s: x.s + (Math.abs(x.s) > MATE_BOUND ? 0 : (Math.random() * 2 - 1) * noise),
  }));
  noisy.sort((a, b) => b.s - a.s);
  const top = noisy[0].s;
  const cands = noisy.slice(0, pool).filter((x) => x.s >= top - tolerance);
  const pick = cands[Math.floor(Math.random() * Math.random() * cands.length)].m;
  return toChessMove(pick, legal) ?? legal[0];
}
