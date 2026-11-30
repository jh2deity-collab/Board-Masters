import type { Difficulty, MoveLogItem } from '../types/game';
import { CHESS_DEFAULT_LEVEL, chessLevelToDifficulty, clampChessLevel } from './chessRank.ts';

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

export function inBounds(r: number, c: number): boolean {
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

