import type { Difficulty, MoveLogItem } from '../types/game';
import { gomokuAIProfile } from './gomokuRank.ts';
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

function inBounds(r: number, c: number): boolean {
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

// --- AI Engine ---
//
// Board model: flat Int8Array (index = row * 15 + col). For every empty cell and
// both colours we cache the line *shape* that colour would make in each of the
// four directions by playing there (five, open four, four, open three, ...).
// The cache is updated incrementally — only the cells on the four lines through
// a changed stone (±4) are touched — so threat queries ("who has a four point?",
// "who threatens an open four?") are cheap enough for VCF / VCT threat-space
// search and an alpha-beta search on top of it.

const N = GOMOKU_SIZE;
const NN = N * N;
const DR = [0, 1, 1, 1] as const;
const DC = [1, 0, 1, -1] as const;

// Line shapes (per direction) a stone at the cell would create.
const SH_NONE = 0;
const SH_ONE = 1;
const SH_C2 = 2;
const SH_O2 = 3;
const SH_C3 = 4;
const SH_O3 = 5;
const SH_FOUR = 6;
const SH_O4 = 7;
const SH_FIVE = 8;
const SHAPE_SCORE = [0, 4, 30, 160, 220, 1300, 1600, 5000, 100000];

// Cell threat levels (combination of the four directions).
const LV_THREE = 2; // makes an open three
const LV_33 = 3; // double open three
const LV_FOUR = 4; // makes a (closed) four
const LV_43 = 5; // four + open three
const LV_WIN = 6; // open four or double four: wins unless the opponent has a five point
const LV_FIVE = 7; // completes five

const WIN = 100_000_000;
const MATE_ZONE = WIN - 1000;
const INF = 1_000_000_000;

const POW3 = [1, 3, 9, 27, 81, 243, 729, 2187];

/**
 * Shape table indexed by the 8 cells around a centre stone on one line
 * (offsets -4..-1, +1..+4 → digits 0..7; 0 empty, 1 own, 2 blocked/off-board).
 */
const SHAPE_TABLE: Uint8Array = buildShapeTable();

function buildShapeTable(): Uint8Array {
  const memo = new Int16Array(6561).fill(-1);
  const digit = (key: number, k: number): number => Math.floor(key / POW3[k]) % 3;
  const classify = (key: number): number => {
    if (memo[key] >= 0) return memo[key];
    let run = 1;
    for (let k = 4; k < 8 && digit(key, k) === 1; k++) run++;
    for (let k = 3; k >= 0 && digit(key, k) === 1; k--) run++;
    let res: number = SH_NONE;
    if (run >= 5) {
      res = SH_FIVE;
    } else {
      let fives = 0;
      let o4 = 0;
      let f4 = 0;
      let o3 = 0;
      let c3 = 0;
      for (let k = 0; k < 8; k++) {
        if (digit(key, k) !== 0) continue;
        const t = classify(key + POW3[k]);
        if (t === SH_FIVE) fives++;
        else if (t === SH_O4) o4++;
        else if (t === SH_FOUR) f4++;
        else if (t === SH_O3) o3++;
        else if (t === SH_C3) c3++;
      }
      if (fives >= 2) res = SH_O4;
      else if (fives === 1) res = SH_FOUR;
      else if (o4 > 0) res = SH_O3;
      else if (f4 > 0) res = SH_C3;
      else if (o3 > 0) res = SH_O2;
      else if (c3 > 0) res = SH_C2;
      else {
        // Any room for a five through the centre at all?
        for (let s = 0; s <= 4 && res === SH_NONE; s++) {
          let ok = true;
          for (let p = s; p < s + 5; p++) {
            if (p === 4) continue;
            if (digit(key, p < 4 ? p : p - 1) === 2) {
              ok = false;
              break;
            }
          }
          if (ok) res = SH_ONE;
        }
      }
    }
    memo[key] = res;
    return res;
  };
  const table = new Uint8Array(6561);
  for (let key = 0; key < 6561; key++) table[key] = classify(key);
  return table;
}

/** Threat level and heuristic value of a cell from its four line shapes (index s0*729+s1*81+s2*9+s3). */
const COMBO_LEVEL = new Uint8Array(6561);
const COMBO_SCORE = new Int32Array(6561);
for (let t = 0; t < 6561; t++) {
  const sh = [Math.floor(t / 729), Math.floor(t / 81) % 9, Math.floor(t / 9) % 9, t % 9];
  let n4o = 0;
  let n4 = 0;
  let n3o = 0;
  let weak = 0;
  let n2o = 0;
  let score = 0;
  for (const x of sh) {
    score += SHAPE_SCORE[x];
    if (x === SH_O4) n4o++;
    else if (x === SH_FOUR) n4++;
    else if (x === SH_O3) n3o++;
    else if (x === SH_O2) {
      n2o++;
      weak++;
    } else if (x === SH_C3) weak++;
  }
  const strong = n4o + n4 + n3o;
  if (strong >= 2) score += 4000;
  else if (strong === 1 && weak >= 1) score += 500;
  else if (n2o >= 2) score += 300;
  COMBO_LEVEL[t] = levelOf(sh[0], sh[1], sh[2], sh[3]);
  COMBO_SCORE[t] = score;
}

/** NBR[(cell * 4 + dir) * 8 + k]: cell at offset (k < 4 ? k - 4 : k - 3) along dir, or -1. */
const NBR: Int16Array = (() => {
  const t = new Int16Array(NN * 32);
  for (let j = 0; j < NN; j++) {
    const r0 = Math.floor(j / N);
    const c0 = j % N;
    for (let d = 0; d < 4; d++) {
      for (let k = 0; k < 8; k++) {
        const o = k < 4 ? k - 4 : k - 3;
        const r = r0 + o * DR[d];
        const c = c0 + o * DC[d];
        t[(j * 4 + d) * 8 + k] = inBounds(r, c) ? r * N + c : -1;
      }
    }
  }
  return t;
})();

/** Deterministic Zobrist keys (lo: 32 bit, hi: 21 bit → exact in a double). */
const ZLO = new Int32Array(NN * 3);
const ZHI = new Int32Array(NN * 3);
(() => {
  let s = 0x9e3779b9 | 0;
  const next = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s | 0;
  };
  for (let i = 0; i < NN * 3; i++) {
    ZLO[i] = next();
    ZHI[i] = next() & 0x1fffff;
  }
})();

class Pos {
  readonly b = new Int8Array(NN);
  /** Stones within Chebyshev distance 2 (candidate filter). */
  readonly nb = new Uint8Array(NN);
  /** Base-3 line keys per colour (see SHAPE_TABLE), kept for every cell. */
  readonly keys: Uint16Array[] = [new Uint16Array(0), new Uint16Array(NN * 4), new Uint16Array(NN * 4)];
  readonly shp: Uint8Array[] = [new Uint8Array(0), new Uint8Array(NN * 4), new Uint8Array(NN * 4)];
  readonly lv: Uint8Array[] = [new Uint8Array(0), new Uint8Array(NN), new Uint8Array(NN)];
  readonly sc: Int32Array[] = [new Int32Array(0), new Int32Array(NN), new Int32Array(NN)];
  /** Number of empty cells per threat level, per colour (kept in step with lv). */
  readonly cnt: Int32Array[] = [new Int32Array(8), Int32Array.of(NN, 0, 0, 0, 0, 0, 0, 0), Int32Array.of(NN, 0, 0, 0, 0, 0, 0, 0)];
  readonly total = [0, 0, 0];
  hlo = 0;
  hhi = 0;
  stones = 0;

  constructor(board: GomokuCell[][]) {
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = board[r][c];
        if (v !== 0) {
          const j = r * N + c;
          this.b[j] = v;
          this.stones++;
          this.hlo ^= ZLO[j * 3 + v];
          this.hhi ^= ZHI[j * 3 + v];
          this.bumpNeighbours(j, 1);
        }
      }
    }
    for (let j = 0; j < NN; j++) {
      for (let p = 1; p <= 2; p++) {
        for (let d = 0; d < 4; d++) {
          const base = (j * 4 + d) * 8;
          let key = 0;
          for (let k = 0; k < 8; k++) {
            const n = NBR[base + k];
            const x = n >= 0 ? this.b[n] : -1;
            key += (x === 0 ? 0 : x === p ? 1 : 2) * POW3[k];
          }
          this.keys[p][j * 4 + d] = key;
          this.shp[p][j * 4 + d] = SHAPE_TABLE[key];
        }
        if (this.b[j] === 0) this.refresh(j, p);
      }
    }
  }

  key(): number {
    return this.hhi * 4294967296 + (this.hlo >>> 0);
  }

  private bumpNeighbours(j: number, delta: number): void {
    const r0 = Math.floor(j / N);
    const c0 = j % N;
    for (let r = Math.max(0, r0 - 2); r <= Math.min(N - 1, r0 + 2); r++) {
      for (let c = Math.max(0, c0 - 2); c <= Math.min(N - 1, c0 + 2); c++) {
        this.nb[r * N + c] += delta;
      }
    }
  }

  /** Shape for `p` at j along d if the empty cell at digit k were an opponent stone. */
  shapeBlocked(j: number, d: number, p: number, k: number): number {
    return SHAPE_TABLE[this.keys[p][j * 4 + d] + 2 * POW3[k]];
  }

  private refresh(j: number, p: number): void {
    const s = this.shp[p];
    const o = j * 4;
    const t = s[o] * 729 + s[o + 1] * 81 + s[o + 2] * 9 + s[o + 3];
    const score = COMBO_SCORE[t];
    const lv = this.lv[p];
    const nl = COMBO_LEVEL[t];
    if (lv[j] !== nl) {
      this.cnt[p][lv[j]]--;
      this.cnt[p][nl]++;
      lv[j] = nl;
    }
    this.total[p] += score - this.sc[p][j];
    this.sc[p][j] = score;
  }

  /** Stone of colour p appears (sign 1) or disappears (sign -1) at j. */
  private updateLines(j: number, p: number, sign: number): void {
    const b = this.b;
    const q = 3 - p;
    const kp = this.keys[p];
    const ko = this.keys[q];
    const sp = this.shp[p];
    const so = this.shp[q];
    const lvP = this.lv[p];
    const lvQ = this.lv[q];
    const scP = this.sc[p];
    const scQ = this.sc[q];
    const cntP = this.cnt[p];
    const cntQ = this.cnt[q];
    let dP = 0;
    let dQ = 0;
    for (let d = 0; d < 4; d++) {
      const base = (j * 4 + d) * 8;
      for (let k = 0; k < 8; k++) {
        const n = NBR[base + k];
        if (n < 0) continue;
        const i = n * 4 + d;
        const w = POW3[7 - k] * sign;
        kp[i] += w;
        ko[i] += 2 * w;
        if (b[n] !== 0) continue; // shapes of occupied cells are rebuilt on removal
        const a1 = SHAPE_TABLE[kp[i]];
        if (a1 !== sp[i]) {
          sp[i] = a1;
          const o = n * 4;
          const t = sp[o] * 729 + sp[o + 1] * 81 + sp[o + 2] * 9 + sp[o + 3];
          const nl = COMBO_LEVEL[t];
          const old = lvP[n];
          if (old !== nl) {
            cntP[old]--;
            cntP[nl]++;
            lvP[n] = nl;
          }
          const score = COMBO_SCORE[t];
          dP += score - scP[n];
          scP[n] = score;
        }
        const a2 = SHAPE_TABLE[ko[i]];
        if (a2 !== so[i]) {
          so[i] = a2;
          const o = n * 4;
          const t = so[o] * 729 + so[o + 1] * 81 + so[o + 2] * 9 + so[o + 3];
          const nl = COMBO_LEVEL[t];
          const old = lvQ[n];
          if (old !== nl) {
            cntQ[old]--;
            cntQ[nl]++;
            lvQ[n] = nl;
          }
          const score = COMBO_SCORE[t];
          dQ += score - scQ[n];
          scQ[n] = score;
        }
      }
    }
    this.total[p] += dP;
    this.total[q] += dQ;
  }

  place(j: number, p: number): void {
    this.b[j] = p;
    this.stones++;
    this.hlo ^= ZLO[j * 3 + p];
    this.hhi ^= ZHI[j * 3 + p];
    this.bumpNeighbours(j, 1);
    for (let q = 1; q <= 2; q++) {
      this.total[q] -= this.sc[q][j];
      this.sc[q][j] = 0;
      this.cnt[q][this.lv[q][j]]--;
      this.cnt[q][0]++;
      this.lv[q][j] = 0;
    }
    this.updateLines(j, p, 1);
  }

  remove(j: number): void {
    const p = this.b[j];
    this.b[j] = 0;
    this.stones--;
    this.hlo ^= ZLO[j * 3 + p];
    this.hhi ^= ZHI[j * 3 + p];
    this.bumpNeighbours(j, -1);
    this.updateLines(j, p, -1);
    for (let q = 1; q <= 2; q++) {
      const k = this.keys[q];
      const sh = this.shp[q];
      for (let i = j * 4; i < j * 4 + 4; i++) sh[i] = SHAPE_TABLE[k[i]];
      this.refresh(j, q);
    }
  }
}

interface Budget {
  deadline: number;
  nodes: number;
  maxNodes: number;
  aborted: boolean;
}

function makeBudget(ms: number, maxNodes: number, hardDeadline: number): Budget {
  return { deadline: Math.min(hardDeadline, Date.now() + ms), nodes: 0, maxNodes, aborted: false };
}

function tick(bd: Budget): boolean {
  if (bd.aborted) return true;
  bd.nodes++;
  if (bd.nodes > bd.maxNodes || ((bd.nodes & 63) === 0 && Date.now() > bd.deadline)) bd.aborted = true;
  return bd.aborted;
}

const CENTRE_BONUS: Int8Array = (() => {
  const t = new Int8Array(NN);
  for (let j = 0; j < NN; j++) t[j] = 14 - Math.abs(Math.floor(j / N) - 7) - Math.abs((j % N) - 7);
  return t;
})();
const omCell = new Int16Array(NN);
const omVal = new Float64Array(NN);

/** Empty cells near stones, best first for `stm` (own attack + blocking value). */
function orderedMoves(P: Pos, stm: number, limit: number): number[] {
  const opp = 3 - stm;
  const scS = P.sc[stm];
  const scO = P.sc[opp];
  const b = P.b;
  const nb = P.nb;
  // keep the best `limit` cells in a small sorted buffer (insertion), ties keep board order
  let n = 0;
  for (let j = 0; j < NN; j++) {
    if (b[j] !== 0 || nb[j] === 0) continue;
    const v = scS[j] * 1.1 + scO[j] + CENTRE_BONUS[j];
    if (n === limit && v <= omVal[n - 1]) continue;
    let i = n < limit ? n++ : n - 1;
    while (i > 0 && omVal[i - 1] < v) {
      omVal[i] = omVal[i - 1];
      omCell[i] = omCell[i - 1];
      i--;
    }
    omVal[i] = v;
    omCell[i] = j;
  }
  const out: number[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = omCell[i];
  return out;
}

function byScore(P: Pos, stm: number, cells: number[]): number[] {
  const opp = 3 - stm;
  return cells.sort(
    (a, b) =>
      P.lv[stm][b] - P.lv[stm][a] ||
      P.sc[stm][b] * 1.1 + P.sc[opp][b] - (P.sc[stm][a] * 1.1 + P.sc[opp][a])
  );
}

/** Cells (on lines through q) where `p` would complete five. */
function fivePointsThrough(P: Pos, q: number, p: number): number[] {
  const out: number[] = [];
  const lv = P.lv[p];
  for (let t = q * 32; t < q * 32 + 32; t++) {
    const n = NBR[t];
    if (n >= 0 && lv[n] === LV_FIVE) out.push(n);
  }
  return out;
}

/**
 * Moves for `def` that remove every one of the attacker's winning points `W`
 * (open-four / double-four points). Only cells on the lines through W[0] can matter.
 */
function defencesAgainst(P: Pos, def: number, W: number[]): number[] {
  const att = 3 - def;
  const w0 = W[0];
  const cand: number[] = [w0];
  for (let t = w0 * 32; t < w0 * 32 + 32; t++) {
    const n = NBR[t];
    if (n >= 0 && P.b[n] === 0) cand.push(n);
  }
  const out: number[] = [];
  for (const q of cand) {
    let ok = true;
    for (const w of W) {
      if (levelAfterBlock(P, w, att, q) === LV_WIN) {
        ok = false;
        break;
      }
    }
    if (ok) out.push(q);
  }
  return out;
}

/** Threat level of `att` at w if the opponent occupied q (only w's line through q changes). */
function levelAfterBlock(P: Pos, w: number, att: number, q: number): number {
  if (w === q) return 0;
  const base = w * 32;
  for (let t = 0; t < 32; t++) {
    if (NBR[base + t] !== q) continue;
    const d = t >> 3;
    const s = P.shp[att];
    const o = w * 4;
    const nd = P.shapeBlocked(w, d, att, t & 7);
    return levelOf(d === 0 ? nd : s[o], d === 1 ? nd : s[o + 1], d === 2 ? nd : s[o + 2], d === 3 ? nd : s[o + 3]);
  }
  return P.lv[att][w];
}

function levelOf(a: number, b: number, c: number, d: number): number {
  let n5 = 0;
  let n4o = 0;
  let n4 = 0;
  let n3o = 0;
  for (const t of [a, b, c, d]) {
    if (t === SH_FIVE) n5++;
    else if (t === SH_O4) n4o++;
    else if (t === SH_FOUR) n4++;
    else if (t === SH_O3) n3o++;
  }
  if (n5) return LV_FIVE;
  if (n4o || n4 >= 2) return LV_WIN;
  if (n4 && n3o) return LV_43;
  if (n4) return LV_FOUR;
  if (n3o >= 2) return LV_33;
  return n3o ? LV_THREE : 0;
}

// --- VCF: victory by continuous fours -------------------------------------

/** Attacker `a` to move. Returns the first move of a winning sequence of fours, or -1. */
function findVcf(P: Pos, a: number, depth: number, bd: Budget, memo: Map<number, number>): number {
  const d = 3 - a;
  const cA = P.cnt[a];
  if (cA[LV_FIVE] === 0) {
    const dF = P.cnt[d][LV_FIVE];
    if (dF >= 2 || depth <= 0) return -1;
    if (dF === 0 && cA[LV_FOUR] + cA[LV_43] + cA[LV_WIN] === 0) return -1;
  }
  const lvA = P.lv[a];
  const lvD = P.lv[d];
  let dFive = -1;
  let dFives = 0;
  for (let j = 0; j < NN; j++) {
    if (lvA[j] === LV_FIVE) return j;
    if (lvD[j] === LV_FIVE) {
      dFives++;
      dFive = j;
    }
  }
  if (dFives >= 2 || depth <= 0) return -1;
  let moves: number[];
  if (dFives === 1) {
    if (lvA[dFive] < LV_FOUR) return -1;
    moves = [dFive];
  } else {
    moves = [];
    for (let j = 0; j < NN; j++) {
      if (lvA[j] === LV_WIN) return j;
      if (lvA[j] >= LV_FOUR) moves.push(j);
    }
    if (moves.length === 0) return -1;
  }
  if (tick(bd)) return -1;
  const key = P.key();
  const seen = memo.get(key);
  if (seen !== undefined && seen >= depth) return -1;
  byScore(P, a, moves);
  for (const q of moves) {
    P.place(q, a);
    const fives = fivePointsThrough(P, q, a);
    let win = fives.length >= 2;
    if (!win && fives.length === 1) {
      const c = fives[0];
      P.place(c, d);
      win = findVcf(P, a, depth - 1, bd, memo) >= 0;
      P.remove(c);
    }
    P.remove(q);
    if (win) return q;
    if (bd.aborted) return -1;
  }
  memo.set(key, depth);
  return -1;
}

// --- VCT: victory by continuous threats (fours and open threes) -----------

interface VctCtx {
  bd: Budget;
  memo: Map<number, number>;
  vcfMemo: Map<number, number>;
  vcfDepth: number;
  width: number;
}

/** Attacker `a` to move. Returns the first move of a forced win, or -1. */
function vctAttack(P: Pos, a: number, depth: number, x: VctCtx): number {
  const d = 3 - a;
  const lvA = P.lv[a];
  const lvD = P.lv[d];
  let dFive = -1;
  let dFives = 0;
  let aWin = -1;
  for (let j = 0; j < NN; j++) {
    if (lvA[j] === LV_FIVE) return j;
    if (lvD[j] === LV_FIVE) {
      dFives++;
      dFive = j;
    } else if (lvA[j] === LV_WIN) aWin = j;
  }
  if (dFives >= 2) return -1;
  if (dFives === 0 && aWin >= 0) return aWin;
  if (tick(x.bd)) return -1;
  if (dFives === 0) {
    const f = findVcf(P, a, x.vcfDepth, x.bd, x.vcfMemo);
    if (f >= 0) return f;
  }
  if (depth <= 0 || x.bd.aborted) return -1;
  const key = P.key();
  const seen = x.memo.get(key);
  if (seen !== undefined && seen >= depth) return -1;
  let moves: number[];
  if (dFives === 1) moves = [dFive];
  else {
    moves = [];
    for (let j = 0; j < NN; j++) if (lvA[j] >= LV_THREE) moves.push(j);
    byScore(P, a, moves);
    if (moves.length > x.width) moves.length = x.width;
  }
  for (const q of moves) {
    P.place(q, a);
    const ok = vctDefend(P, a, depth - 1, x);
    P.remove(q);
    if (ok) return q;
    if (x.bd.aborted) return -1;
  }
  x.memo.set(key, depth);
  return -1;
}

/**
 * Iterative deepening over vctAttack: short wins are found first and every completed depth
 * lands in the (persistent) memo, so the next move resumes deeper instead of starting over.
 */
function vctIterative(P: Pos, a: number, maxDepth: number, x: VctCtx): number {
  for (let d = 1; d <= maxDepth; d++) {
    const f = vctAttack(P, a, d, x);
    if (f >= 0 || x.bd.aborted) return f;
  }
  return -1;
}

/** Defender to move after an attacker threat. True = the attacker still wins. */
function vctDefend(P: Pos, a: number, depth: number, x: VctCtx): boolean {
  const d = 3 - a;
  if (tick(x.bd)) return false;
  const lvA = P.lv[a];
  const lvD = P.lv[d];
  let aFive = -1;
  let aFives = 0;
  const W: number[] = [];
  const fours: number[] = [];
  for (let j = 0; j < NN; j++) {
    if (lvD[j] === LV_FIVE) return false;
    if (lvA[j] === LV_FIVE) {
      aFives++;
      aFive = j;
    } else if (lvA[j] === LV_WIN) W.push(j);
    if (lvD[j] >= LV_FOUR) fours.push(j);
  }
  if (aFives >= 2) return true;
  if (aFives === 1) {
    P.place(aFive, d);
    const r = vctAttack(P, a, depth, x) >= 0;
    P.remove(aFive);
    return r;
  }
  if (W.length === 0) return false; // not forcing
  // Counter-fours: defender gains tempo, attacker must answer.
  if (fours.length > 0) {
    if (depth <= 0) return false; // be conservative: assume the defence holds
    for (const q of fours) {
      if (lvD[q] === LV_WIN) return false;
      P.place(q, d);
      const fives = fivePointsThrough(P, q, d);
      let r = false;
      if (fives.length === 1) {
        P.place(fives[0], a);
        r = vctDefend(P, a, depth - 1, x);
        P.remove(fives[0]);
      }
      P.remove(q);
      if (!r) return false;
    }
  }
  const blocks = defencesAgainst(P, d, W);
  for (const q of blocks) {
    if (lvD[q] >= LV_FOUR) continue; // already examined
    P.place(q, d);
    const r = vctAttack(P, a, depth, x) >= 0;
    P.remove(q);
    if (!r) return false;
  }
  return true;
}

// --- Alpha-beta search -----------------------------------------------------

interface TTEntry {
  depth: number;
  value: number;
  flag: 0 | 1 | 2; // 0 exact, 1 lower bound, 2 upper bound
  move: number;
}

interface SearchCtx {
  P: Pos;
  bd: Budget;
  /** Transposition tables per side to move. */
  tt: Map<number, TTEntry>[];
  breadth: number;
}

function evaluate(P: Pos, stm: number, stmMax: number, oppMax: number): number {
  const opp = 3 - stm;
  let v = P.total[stm] * 1.1 - P.total[opp];
  if (oppMax < LV_FOUR) {
    if (stmMax >= LV_43) v += 30000;
    else if (stmMax === LV_33) v += 8000;
  }
  return v;
}

/** Moves worth searching for `stm`, given the threat situation. null = lost. */
function nodeMoves(P: Pos, stm: number, breadth: number, oppFive: number, W: number[]): number[] | null {
  if (oppFive >= 0) return [oppFive];
  if (W.length > 0) {
    const set = new Set<number>(defencesAgainst(P, stm, W));
    const lvS = P.lv[stm];
    for (let j = 0; j < NN; j++) if (lvS[j] >= LV_FOUR) set.add(j);
    if (set.size === 0) return null;
    return byScore(P, stm, [...set]);
  }
  return orderedMoves(P, stm, breadth);
}

function negamax(ctx: SearchCtx, stm: number, depth: number, alpha: number, beta: number, ply: number): number {
  const P = ctx.P;
  if (tick(ctx.bd)) return 0;
  const opp = 3 - stm;
  const lvO = P.lv[opp];
  const cS = P.cnt[stm];
  const cO = P.cnt[opp];
  if (cS[LV_FIVE] > 0) return WIN - ply;
  const oppFives = cO[LV_FIVE];
  let stmMax = LV_WIN;
  while (stmMax > 0 && cS[stmMax] === 0) stmMax--;
  let oppMax = LV_FIVE;
  while (oppMax > 0 && cO[oppMax] === 0) oppMax--;
  let oppFive = -1;
  const W: number[] = [];
  if (oppFives === 1 || (oppFives === 0 && cO[LV_WIN] > 0 && stmMax < LV_WIN)) {
    for (let j = 0; j < NN; j++) {
      const o = lvO[j];
      if (o === LV_FIVE) oppFive = j;
      else if (o === LV_WIN) W.push(j);
    }
  }
  if (oppFives >= 2) return -(WIN - ply - 1);
  if (oppFives === 0 && stmMax === LV_WIN) return WIN - ply - 2;
  if (depth <= 0 && oppFives === 0) return evaluate(P, stm, stmMax, oppMax);

  const key = P.key();
  const e = ctx.tt[stm].get(key);
  let ttMove = -1;
  if (e) {
    ttMove = e.move;
    if (e.depth >= depth) {
      if (e.flag === 0) return e.value;
      if (e.flag === 1 && e.value >= beta) return e.value;
      if (e.flag === 2 && e.value <= alpha) return e.value;
    }
  }

  const moves = nodeMoves(P, stm, ctx.breadth, oppFive, W);
  if (moves === null) return -(WIN - ply - 3);
  if (ttMove >= 0) {
    const i = moves.indexOf(ttMove);
    if (i > 0) {
      moves.splice(i, 1);
      moves.unshift(ttMove);
    }
  }
  const nd = moves.length === 1 && ply < 24 ? depth : depth - 1;
  const alpha0 = alpha;
  let best = -INF;
  let bestMove = moves[0];
  for (const m of moves) {
    P.place(m, stm);
    const v = -negamax(ctx, opp, nd, -beta, -alpha, ply + 1);
    P.remove(m);
    if (ctx.bd.aborted) return 0;
    if (v > best) {
      best = v;
      bestMove = m;
    }
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  ctx.tt[stm].set(key, {
    depth,
    value: best,
    flag: best <= alpha0 ? 2 : best >= beta ? 1 : 0,
    move: bestMove,
  });
  return best;
}

// --- Caches kept between moves ---------------------------------------------
//
// Threat-search results ("no VCF / VCT from here within depth d") and search bounds only
// depend on the position and on who is to move, so they stay valid for the next move; the
// worker keeps this module alive for the whole game. Keyed per side to move (and per VCT
// width), reset when the strength profile changes or the tables grow too large.

const CACHE_LIMIT = 300_000;
const memoMaps = new Map<string, Map<number, number>>();
/** Search bounds depend on the move breadth, so each breadth has its own tables. */
const ttSets = new Map<number, Map<number, TTEntry>[]>();

function memoFor(name: string): Map<number, number> {
  let m = memoMaps.get(name);
  if (!m) {
    m = new Map();
    memoMaps.set(name, m);
  }
  return m;
}

function ttFor(breadth: number): Map<number, TTEntry>[] {
  let t = ttSets.get(breadth);
  if (!t) {
    t = [new Map(), new Map(), new Map()];
    ttSets.set(breadth, t);
  }
  return t;
}

function prepareCaches(): void {
  let size = 0;
  for (const t of ttSets.values()) size += t[1].size + t[2].size;
  for (const m of memoMaps.values()) size += m.size;
  if (size > CACHE_LIMIT) {
    memoMaps.clear();
    ttSets.clear();
  }
}

function toCoord(j: number): GomokuCoord {
  return { row: Math.floor(j / N), col: j % N };
}

function pickBiased<T>(list: T[]): T {
  return list[Math.floor(Math.random() * Math.random() * list.length)];
}

export function computeGomokuAIMove(state: GomokuState): GomokuCoord | null {
  if (state.status !== 'playing') return null;
  const profile = gomokuAIProfile(state.rank ?? DEFAULT_RANK);
  prepareCaches();
  const me = 2;
  const opp = 1;
  const P = new Pos(state.board);
  if (P.stones === 0) return { row: 7, col: 7 };
  const hardDeadline = Date.now() + profile.timeMs;

  // 1. Win now.
  const myFives: number[] = [];
  const oppFives: number[] = [];
  for (let j = 0; j < NN; j++) {
    if (P.lv[me][j] === LV_FIVE) myFives.push(j);
    if (P.lv[opp][j] === LV_FIVE) oppFives.push(j);
  }
  if (myFives.length > 0) return toCoord(myFives[0]);

  // 2. Block the opponent's five (weak ranks sometimes overlook it).
  if (oppFives.length > 0 && Math.random() >= profile.missBlock) {
    return toCoord(byScore(P, me, oppFives)[0]);
  }

  const ordered = orderedMoves(P, me, 40);
  if (ordered.length === 0) {
    for (let j = 0; j < NN; j++) if (P.b[j] === 0) return toCoord(j);
    return null;
  }

  // 3. Careless move from the wider candidate list.
  if (Math.random() < profile.blunder) {
    return toCoord(ordered[Math.floor(Math.random() * Math.min(12, ordered.length))]);
  }

  // 4. Own forced wins: VCF, then VCT.
  if (oppFives.length === 0) {
    if (profile.vcfDepth > 0) {
      const bd = makeBudget(profile.timeMs * 0.15, 200_000, hardDeadline);
      const f = findVcf(P, me, profile.vcfDepth, bd, memoFor(`f${me}`));
      if (f >= 0) return toCoord(f);
    }
    if (profile.vctDepth > 0) {
      const x: VctCtx = {
        bd: makeBudget(profile.timeMs * 0.25, 400_000, hardDeadline),
        memo: memoFor(`t${me}:12`),
        vcfMemo: memoFor(`f${me}`),
        vcfDepth: Math.min(profile.vcfDepth, 10),
        width: 12,
      };
      const f = vctIterative(P, me, profile.vctDepth, x);
      if (f >= 0) return toCoord(f);
    }
  }

  // 5. Candidate moves.
  let cands: number[];
  const W: number[] = [];
  for (let j = 0; j < NN; j++) if (P.lv[opp][j] === LV_WIN) W.push(j);
  if (oppFives.length > 0) {
    cands = ordered.slice(0, profile.breadth);
  } else if (profile.threatAware && W.length > 0) {
    cands = nodeMoves(P, me, profile.breadth, -1, W) ?? ordered.slice(0, profile.breadth);
  } else {
    cands = ordered.slice(0, profile.breadth);
  }

  // 6. Refuse moves that leave the opponent a forced win. My stone can never
  //    help the opponent, so if they have no VCF/VCT now (as if I passed), no
  //    move of mine can give them one — the costly filter runs only when needed.
  if (oppFives.length === 0 && (profile.defendVcf || profile.defendVct)) {
    const pool = new Set<number>(cands);
    for (const j of ordered.slice(0, 24)) pool.add(j);
    for (let j = 0; j < NN; j++) if (P.lv[me][j] >= LV_FOUR) pool.add(j);
    let safe = byScore(P, me, [...pool]);
    let filtered = false;
    if (profile.defendVcf) {
      const vcfMemo = memoFor(`f${opp}`);
      const vcfBd = makeBudget(profile.timeMs * 0.2, 300_000, hardDeadline);
      const oppHasVcf = (): boolean => {
        vcfBd.aborted = false;
        vcfBd.nodes = 0;
        return findVcf(P, opp, profile.vcfDepth, vcfBd, vcfMemo) >= 0;
      };
      if (oppHasVcf()) {
        const next = safe.filter((q) => {
          if (Date.now() > vcfBd.deadline) return true;
          P.place(q, me);
          const bad = oppHasVcf();
          P.remove(q);
          return !bad;
        });
        if (next.length > 0) {
          safe = next;
          filtered = true;
        }
      }
    }
    if (profile.defendVct) {
      const x: VctCtx = {
        bd: makeBudget(profile.timeMs * 0.25, 400_000, hardDeadline),
        memo: memoFor(`t${opp}:10`),
        vcfMemo: memoFor(`f${opp}`),
        vcfDepth: Math.min(profile.vcfDepth, 10),
        width: 10,
      };
      const vctDepth = Math.max(2, profile.vctDepth - 1);
      if (vctIterative(P, opp, vctDepth, x) >= 0 && !x.bd.aborted) {
        const next: number[] = [];
        for (const q of safe) {
          if (x.bd.aborted) break;
          P.place(q, me);
          const bad = vctAttack(P, opp, vctDepth, x) >= 0;
          P.remove(q);
          if (!bad && !x.bd.aborted) next.push(q);
        }
        if (next.length > 0) {
          safe = next;
          filtered = true;
        }
      }
    }
    if (filtered) cands = safe.slice(0, Math.max(profile.breadth, 4));
  }

  if (cands.length === 1) return toCoord(cands[0]);

  // 7. Shape heuristics only (lowest ranks).
  if (profile.depth === 0) {
    return toCoord(pickBiased(cands.slice(0, profile.pool)));
  }

  // 8. Iterative-deepening alpha-beta over the candidates.
  const ctx: SearchCtx = {
    P,
    bd: makeBudget(profile.timeMs, 5_000_000, hardDeadline),
    tt: ttFor(profile.breadth),
    breadth: profile.breadth,
  };
  const exact = profile.pool > 1;
  let scored: { move: number; score: number }[] = cands.map((m) => ({ move: m, score: 0 }));
  for (let depth = 1; depth <= profile.depth; depth++) {
    const iter: { move: number; score: number }[] = [];
    let alpha = -INF;
    for (const { move } of scored) {
      P.place(move, me);
      const v = -negamax(ctx, opp, depth - 1, -INF, exact ? INF : -alpha, 1);
      P.remove(move);
      if (ctx.bd.aborted) break;
      iter.push({ move, score: v });
      if (v > alpha) alpha = v;
    }
    if (ctx.bd.aborted) {
      // Keep a partially searched iteration only if it found a better first move.
      if (iter.length > 0 && !exact) {
        const bestPartial = iter.reduce((a, b) => (b.score > a.score ? b : a));
        if (bestPartial.move !== scored[0].move && bestPartial.score > iter[0].score) {
          scored = [bestPartial, ...scored.filter((s) => s.move !== bestPartial.move)];
        }
      }
      break;
    }
    // Moves cut off by alpha-beta only carry an upper bound; stable sort keeps order.
    scored = iter.sort((a, b) => b.score - a.score);
    if (scored[0].score >= MATE_ZONE) break; // forced win found
  }

  const pool = scored.slice(0, Math.max(1, profile.pool));
  // Never sample a losing move when a non-losing one exists.
  const viable = pool.filter((s) => s.score > -MATE_ZONE);
  return toCoord(pickBiased(viable.length > 0 ? viable : pool).move);
}
