import type { Difficulty, MoveLogItem } from '../types/game';
import { badukAIProfile, type BadukAIProfile } from './badukRank.ts';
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
const ORTHO: readonly [number, number][] = [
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

function inBounds(size: number, r: number, c: number): boolean {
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

// --- Baduk AI ---
//
// The AI works on flat Int8Array boards (index = row * n + col) for speed. Pieces:
//  * tactical reader (`canCapture` / `canEscape`): reads out ladders and simple capture
//    sequences for strings with one or two liberties;
//  * positional evaluator (`evaluatePosition`): distance-based influence for open areas,
//    exact credit for small sealed regions, tactically dead strings removed, plus the value
//    of the side to move's best capture/defence;
//  * candidate generator (`generateCandidates`): shape/tactical heuristics + evaluation delta;
//  * 단 ranks: a time-bounded two-ply search (candidate → opponent's best replies → evaluation).

interface BadukGeo {
  n: number;
  nn: number;
  /** nn*4 orthogonal neighbours (-1 = off board) */
  nbr: Int16Array;
  /** nn*4 diagonal neighbours (-1 = off board) */
  diag: Int16Array;
  /** distance to the nearest edge (0 = first line) */
  edge: Uint8Array;
  /** influence kernel: points within Manhattan distance 4 and their weights */
  kStart: Int32Array;
  kPt: Int16Array;
  kW: Float32Array;
  /** how much an influenced (not yet sealed) empty point is worth: edges/corners are surer */
  lw: Float32Array;
  /** Zobrist keys for the tactical cache */
  zs: Int32Array;
  zl: Int32Array;
  za: Int32Array;
  mark: Int32Array;
  lmark: Int32Array;
  amark: Int32Array;
  gStones: Int16Array;
  gLibs: Int16Array;
}

const KERNEL_W = [0, 1, 0.55, 0.3, 0.14];
const geoCache = new Map<number, BadukGeo>();

function badukGeo(n: number): BadukGeo {
  const cached = geoCache.get(n);
  if (cached) return cached;
  const nn = n * n;
  const nbr = new Int16Array(nn * 4).fill(-1);
  const diag = new Int16Array(nn * 4).fill(-1);
  const edge = new Uint8Array(nn);
  const lw = new Float32Array(nn);
  const kStart = new Int32Array(nn + 1);
  const kPtList: number[] = [];
  const kWList: number[] = [];
  const DG: readonly [number, number][] = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const p = r * n + c;
      for (let k = 0; k < 4; k++) {
        const nr = r + ORTHO[k][0];
        const nc = c + ORTHO[k][1];
        if (inBounds(n, nr, nc)) nbr[p * 4 + k] = nr * n + nc;
        const dr = r + DG[k][0];
        const dc = c + DG[k][1];
        if (inBounds(n, dr, dc)) diag[p * 4 + k] = dr * n + dc;
      }
      const e = Math.min(r, c, n - 1 - r, n - 1 - c);
      edge[p] = e;
      lw[p] = e <= 3 ? 1 : e === 4 ? 0.85 : e === 5 ? 0.7 : 0.55;
      kStart[p] = kPtList.length;
      for (let dr = -4; dr <= 4; dr++) {
        for (let dc = -4; dc <= 4; dc++) {
          const d = Math.abs(dr) + Math.abs(dc);
          if (d === 0 || d > 4 || !inBounds(n, r + dr, c + dc)) continue;
          kPtList.push((r + dr) * n + (c + dc));
          kWList.push(KERNEL_W[d]);
        }
      }
    }
  }
  kStart[nn] = kPtList.length;
  let seed = 0x2545f491 ^ n;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed | 0;
  };
  const zs = new Int32Array(nn);
  const zl = new Int32Array(nn);
  const za = new Int32Array(nn);
  for (let i = 0; i < nn; i++) {
    zs[i] = rnd();
    zl[i] = rnd();
    za[i] = rnd();
  }
  const geo: BadukGeo = {
    n,
    nn,
    nbr,
    diag,
    edge,
    kStart,
    kPt: Int16Array.from(kPtList),
    kW: Float32Array.from(kWList),
    lw,
    zs,
    zl,
    za,
    mark: new Int32Array(nn),
    lmark: new Int32Array(nn),
    amark: new Int32Array(nn),
    gStones: new Int16Array(nn),
    gLibs: new Int16Array(nn),
  };
  geoCache.set(n, geo);
  return geo;
}

let stampCounter = 1;
let scanCount = 0;
let playKo = -1;

/** Flood the string at p: returns its liberty count, fills G.gStones (scanCount) and G.gLibs. */
function scanString(G: BadukGeo, b: Int8Array, p: number): number {
  const color = b[p];
  const st = ++stampCounter;
  const stones = G.gStones;
  const mark = G.mark;
  const lmark = G.lmark;
  const nbr = G.nbr;
  let ns = 1;
  let nl = 0;
  stones[0] = p;
  mark[p] = st;
  for (let i = 0; i < ns; i++) {
    const q = stones[i] * 4;
    for (let k = 0; k < 4; k++) {
      const r = nbr[q + k];
      if (r < 0) continue;
      const v = b[r];
      if (v === 0) {
        if (lmark[r] !== st) {
          lmark[r] = st;
          G.gLibs[nl++] = r;
        }
      } else if (v === color && mark[r] !== st) {
        mark[r] = st;
        stones[ns++] = r;
      }
    }
  }
  scanCount = ns;
  return nl;
}

/** Play in place. Returns stones captured, or -1 for suicide (board then unchanged). Sets playKo. */
function playFlat(G: BadukGeo, b: Int8Array, p: number, color: number): number {
  b[p] = color;
  const opp = 3 - color;
  let cap = 0;
  let lastCap = -1;
  for (let k = 0; k < 4; k++) {
    const r = G.nbr[p * 4 + k];
    if (r < 0 || b[r] !== opp) continue;
    if (scanString(G, b, r) === 0) {
      for (let i = 0; i < scanCount; i++) b[G.gStones[i]] = 0;
      cap += scanCount;
      lastCap = r;
    }
  }
  const nl = scanString(G, b, p);
  if (nl === 0) {
    b[p] = 0;
    playKo = -1;
    return -1;
  }
  playKo = cap === 1 && scanCount === 1 && nl === 1 ? lastCap : -1;
  return cap;
}

function isTrueEyeFlat(G: BadukGeo, b: Int8Array, p: number, color: number): boolean {
  for (let k = 0; k < 4; k++) {
    const r = G.nbr[p * 4 + k];
    if (r >= 0 && b[r] !== color) return false;
  }
  let total = 0;
  let enemy = 0;
  const opp = 3 - color;
  for (let k = 0; k < 4; k++) {
    const r = G.diag[p * 4 + k];
    if (r < 0) continue;
    total++;
    if (b[r] === opp) enemy++;
  }
  return total < 4 ? enemy === 0 : enemy <= 1;
}

// --- tactical reading ---

let tacNodes = 0;
let tacLimit = 0;

/** Attacker to move: can the string at s be captured? (ladders / direct chases) */
function canCapture(G: BadukGeo, b: Int8Array, s: number, ko: number): boolean {
  if (++tacNodes > tacLimit) return false;
  const nl = scanString(G, b, s);
  if (nl === 1) return G.gLibs[0] !== ko;
  if (nl !== 2) return false;
  const att = 3 - b[s];
  const l0 = G.gLibs[0];
  const l1 = G.gLibs[1];
  for (let i = 0; i < 2; i++) {
    const L = i === 0 ? l0 : l1;
    if (L === ko) continue;
    const c = b.slice();
    if (playFlat(G, c, L, att) < 0) continue;
    if (!canEscape(G, c, s, playKo)) return true;
  }
  return false;
}

/** Defender to move: can the string at s get away (≥3 liberties or uncapturable 2)? */
function canEscape(G: BadukGeo, b: Int8Array, s: number, ko: number): boolean {
  if (++tacNodes > tacLimit) return true;
  const nl = scanString(G, b, s);
  if (nl >= 2) return true;
  if (nl === 0) return false;
  const color = b[s];
  const att = 3 - color;
  const moves: number[] = [G.gLibs[0]];
  const stones = G.gStones.slice(0, scanCount);
  const ast = ++stampCounter;
  for (const q of stones) {
    for (let k = 0; k < 4; k++) {
      const r = G.nbr[q * 4 + k];
      if (r < 0 || b[r] !== att || G.amark[r] === ast) continue;
      const libs = scanString(G, b, r);
      for (let i = 0; i < scanCount; i++) G.amark[G.gStones[i]] = ast;
      if (libs === 1 && !moves.includes(G.gLibs[0])) moves.push(G.gLibs[0]);
    }
  }
  for (const m of moves) {
    if (m === ko) continue;
    const c = b.slice();
    if (playFlat(G, c, m, color) < 0) continue;
    const k2 = playKo;
    const nl2 = scanString(G, c, s);
    if (nl2 >= 3) return true;
    if (nl2 <= 1) continue;
    if (!canCapture(G, c, s, k2)) return true;
  }
  return false;
}

// --- evaluation ---

interface EvalCtx {
  G: BadukGeo;
  /** tactical node budget per query (0 = no reading) */
  budget: number;
  cache: Map<number, boolean>;
  /** empty regions up to this size bordered by one colour count as sure territory */
  sealMax: number;
  /** tactical nodes spent / allowed for this whole move (keeps the worst case bounded) */
  spent: number;
  cap: number;
  /** Monte-Carlo ownership of the root position (+1 White … -1 Black), or null. */
  own: Float32Array | null;
  /** Liberties each stone's string had at the root (0 = empty there). */
  rootLib: Uint8Array | null;
  /** Mean ownership against a string beyond which it counts as dead. */
  deadT: number;
}

/** Key of a string's tactical situation: its stones, liberties and adjacent enemy stones. */
function tacticalKey(G: BadukGeo, b: Int8Array, s: number, mode: number): number {
  const nl = scanString(G, b, s);
  const color = b[s];
  let h = mode * 0x3c6ef372 + color * 0x1b873593;
  const ns = scanCount;
  for (let i = 0; i < nl; i++) h ^= G.zl[G.gLibs[i]];
  const ast = ++stampCounter;
  for (let i = 0; i < ns; i++) {
    const q = G.gStones[i];
    h ^= G.zs[q];
    for (let k = 0; k < 4; k++) {
      const r = G.nbr[q * 4 + k];
      if (r >= 0 && b[r] === 3 - color && G.amark[r] !== ast) {
        G.amark[r] = ast;
        h ^= G.za[r];
      }
    }
  }
  return h;
}

function cachedCapture(E: EvalCtx, b: Int8Array, s: number): boolean {
  const key = tacticalKey(E.G, b, s, 1);
  const hit = E.cache.get(key);
  if (hit !== undefined) return hit;
  if (E.spent > E.cap) return false;
  tacNodes = 0;
  tacLimit = E.budget;
  const res = canCapture(E.G, b, s, -1);
  E.spent += tacNodes;
  E.cache.set(key, res);
  return res;
}

function cachedEscape(E: EvalCtx, b: Int8Array, s: number): boolean {
  const key = tacticalKey(E.G, b, s, 2);
  const hit = E.cache.get(key);
  if (hit !== undefined) return hit;
  if (E.spent > E.cap) return true;
  tacNodes = 0;
  tacLimit = E.budget;
  const res = canEscape(E.G, b, s, -1);
  E.spent += tacNodes;
  E.cache.set(key, res);
  return res;
}

const evalStones = new Int16Array(361);
const evalInfl = new Float32Array(361);

/** Area estimate (White minus Black, no komi) with `toMove` to play next. */
function evaluatePosition(E: EvalCtx, b0: Int8Array, toMove: number): number {
  const G = E.G;
  const nn = G.nn;
  const b = b0.slice();
  let tactical = 0; // from toMove's point of view
  if (E.budget > 0) {
    const visited = new Uint8Array(nn);
    let vY1 = 0;
    let vX1 = 0;
    let vX2 = 0;
    const deadX: number[] = [];
    const deadAll: number[] = [];
    const own = E.own;
    const rootLib = E.rootLib;
    for (let p = 0; p < nn; p++) {
      if (b[p] === 0 || visited[p]) continue;
      const nl = scanString(G, b, p);
      const ns = scanCount;
      for (let i = 0; i < ns; i++) visited[G.gStones[i]] = 1;
      if (own && rootLib) {
        // strings the playouts see dying (and that have not gained liberties since) are dead
        let o = 0;
        let rl = 0;
        for (let i = 0; i < ns; i++) {
          const q = G.gStones[i];
          o += own[q];
          if (rootLib[q] > rl) rl = rootLib[q];
        }
        o = (b[p] === 2 ? o : -o) / ns;
        if (o < -E.deadT && nl <= Math.max(rl, 2) + 1) {
          deadAll.push(p);
          continue;
        }
      }
      if (nl > 2) continue;
      const value = 6 * ns + 6; // stones + the area they would have claimed
      if (b[p] === toMove) {
        if (nl === 1 && !cachedEscape(E, b, p)) {
          deadX.push(p);
          continue;
        }
        // can the opponent take it if toMove ignores it?
        if (cachedCapture(E, b, p)) {
          if (value > vX1) {
            vX2 = vX1;
            vX1 = value;
          } else if (value > vX2) vX2 = value;
        }
      } else if (cachedCapture(E, b, p)) {
        if (value > vY1) vY1 = value;
      }
    }
    tactical = Math.max(vY1 - vX1, -vX2);
    // strings of the side to move that cannot be saved are gone
    for (const p of deadAll) deadX.push(p);
    for (const p of deadX) {
      if (b[p] === 0) continue;
      scanString(G, b, p);
      for (let i = 0; i < scanCount; i++) b[G.gStones[i]] = 0;
    }
  }

  // influence of the living stones
  const infl = evalInfl;
  infl.fill(0, 0, nn);
  let total = 0;
  for (let p = 0; p < nn; p++) {
    const v = b[p];
    if (v === 0) continue;
    const s = v === 2 ? 1 : -1;
    total += s;
    const end = G.kStart[p + 1];
    for (let k = G.kStart[p]; k < end; k++) infl[G.kPt[k]] += s * G.kW[k];
  }
  // empty regions: sealed small regions are sure territory, the rest goes by influence
  const reg = G.mark;
  const st = ++stampCounter;
  const stack = evalStones;
  for (let p = 0; p < nn; p++) {
    if (b[p] !== 0 || reg[p] === st) continue;
    let sp = 0;
    let size = 0;
    let touchB = false;
    let touchW = false;
    let inflSum = 0;
    stack[sp++] = p;
    reg[p] = st;
    while (sp > 0) {
      const q = stack[--sp];
      size++;
      const x = infl[q];
      inflSum += (x > 1 ? 1 : x < -1 ? -1 : x) * G.lw[q];
      for (let k = 0; k < 4; k++) {
        const r = G.nbr[q * 4 + k];
        if (r < 0) continue;
        const v = b[r];
        if (v === 1) touchB = true;
        else if (v === 2) touchW = true;
        else if (reg[r] !== st) {
          reg[r] = st;
          stack[sp++] = r;
        }
      }
    }
    if (size <= E.sealMax && touchW !== touchB) total += touchW ? size : -size;
    else total += inflSum;
  }
  return total + (toMove === 2 ? tactical : -tactical);
}

/** Plain area count (White minus Black, no komi) exactly as scoreBadukBoard sees it. */
function rawAreaFlat(G: BadukGeo, b: Int8Array): number {
  const nn = G.nn;
  const reg = G.lmark;
  const st = ++stampCounter;
  const stack = evalStones;
  let total = 0;
  for (let p = 0; p < nn; p++) {
    const v = b[p];
    if (v === 2) total++;
    else if (v === 1) total--;
    else if (reg[p] !== st) {
      let sp = 0;
      let size = 0;
      let touchB = false;
      let touchW = false;
      stack[sp++] = p;
      reg[p] = st;
      while (sp > 0) {
        const q = stack[--sp];
        size++;
        for (let k = 0; k < 4; k++) {
          const r = G.nbr[q * 4 + k];
          if (r < 0) continue;
          const w = b[r];
          if (w === 1) touchB = true;
          else if (w === 2) touchW = true;
          else if (reg[r] !== st) {
            reg[r] = st;
            stack[sp++] = r;
          }
        }
      }
      if (touchW && !touchB) total += size;
      else if (touchB && !touchW) total -= size;
    }
  }
  return total;
}

// --- Monte-Carlo ownership ---
//
// Light random playouts (no own-eye filling, ataris answered first) estimate who ends up
// owning every point. The 단 ranks use it to see which strings are already dead (something
// the influence map and the ladder reader cannot judge for big, eyeless groups), both in the
// evaluation and to decide when to clean up and pass. Strings are tracked incrementally with
// pseudo-liberties (count, sum and sum of squares give an exact atari test).

interface McBoard {
  b: Int8Array;
  head: Int16Array;
  next: Int16Array;
  plib: Int32Array;
  lsum: Float64Array;
  lsq: Float64Array;
  empt: Int16Array;
  where: Int16Array;
  ne: number;
}

let mcBoardCache: McBoard | null = null;

function mcBoard(nn: number): McBoard {
  if (mcBoardCache && mcBoardCache.b.length === nn) return mcBoardCache;
  mcBoardCache = {
    b: new Int8Array(nn),
    head: new Int16Array(nn),
    next: new Int16Array(nn),
    plib: new Int32Array(nn),
    lsum: new Float64Array(nn),
    lsq: new Float64Array(nn),
    empt: new Int16Array(nn),
    where: new Int16Array(nn),
    ne: 0,
  };
  return mcBoardCache;
}

let mcSeed = 0x6d2b79f5;

function mcRand(n: number): number {
  mcSeed ^= mcSeed << 13;
  mcSeed ^= mcSeed >>> 17;
  mcSeed ^= mcSeed << 5;
  return (mcSeed >>> 0) % n;
}

function mcAtari(B: McBoard, h: number): boolean {
  const n = B.plib[h];
  return n > 0 && n * B.lsq[h] === B.lsum[h] * B.lsum[h];
}

let mcKoOut = -1;

/** Put a stone on an empty point (legality already checked). Returns stones captured; sets mcKoOut. */
function mcPlay(G: BadukGeo, B: McBoard, p: number, color: number): number {
  const { b, head, next, plib, lsum, lsq, empt, where } = B;
  const nbr = G.nbr;
  const opp = 3 - color;
  b[p] = color;
  head[p] = p;
  next[p] = p;
  plib[p] = 0;
  lsum[p] = 0;
  lsq[p] = 0;
  const wi = where[p];
  const le = empt[--B.ne];
  empt[wi] = le;
  where[le] = wi;
  for (let k = 0; k < 4; k++) {
    const r = nbr[p * 4 + k];
    if (r < 0) continue;
    if (b[r] === 0) {
      plib[p]++;
      lsum[p] += r;
      lsq[p] += r * r;
    } else {
      const h = head[r];
      plib[h]--;
      lsum[h] -= p;
      lsq[h] -= p * p;
    }
  }
  // merge own neighbours into their string (the new stone's string is relabelled)
  for (let k = 0; k < 4; k++) {
    const r = nbr[p * 4 + k];
    if (r < 0 || b[r] !== color) continue;
    const drop = head[p];
    const keep = head[r];
    if (drop === keep) continue;
    let s = drop;
    do {
      head[s] = keep;
      s = next[s];
    } while (s !== drop);
    const t = next[keep];
    next[keep] = next[drop];
    next[drop] = t;
    plib[keep] += plib[drop];
    lsum[keep] += lsum[drop];
    lsq[keep] += lsq[drop];
  }
  // captures
  let captured = 0;
  let capAt = -1;
  for (let k = 0; k < 4; k++) {
    const r = nbr[p * 4 + k];
    if (r < 0 || b[r] !== opp || plib[head[r]] !== 0) continue;
    const h = head[r];
    let s = h;
    do {
      b[s] = 0;
      where[s] = B.ne;
      empt[B.ne++] = s;
      captured++;
      capAt = s;
      s = next[s];
    } while (s !== h);
    s = h;
    do {
      for (let k2 = 0; k2 < 4; k2++) {
        const q = nbr[s * 4 + k2];
        if (q >= 0 && b[q] !== 0) {
          const hq = head[q];
          plib[hq]++;
          lsum[hq] += s;
          lsq[hq] += s * s;
        }
      }
      s = next[s];
    } while (s !== h);
  }
  const hp = head[p];
  mcKoOut = captured === 1 && next[hp] === hp && mcAtari(B, hp) ? capAt : -1;
  return captured;
}

/** Legal for `color` and not filling its own (true-looking) eye. */
function mcGood(G: BadukGeo, B: McBoard, p: number, color: number, ko: number): boolean {
  if (p === ko) return false;
  const b = B.b;
  const nbr = G.nbr;
  let ownN = 0;
  let edgeN = 0;
  let emptyN = 0;
  for (let k = 0; k < 4; k++) {
    const r = nbr[p * 4 + k];
    if (r < 0) edgeN++;
    else if (b[r] === 0) emptyN++;
    else if (b[r] === color) ownN++;
  }
  if (ownN + edgeN === 4) {
    let bad = 0;
    for (let k = 0; k < 4; k++) {
      const r = G.diag[p * 4 + k];
      if (r >= 0 && b[r] === 3 - color) bad++;
    }
    if (bad < (edgeN > 0 ? 1 : 2)) return false;
  }
  if (emptyN > 0) return true;
  for (let k = 0; k < 4; k++) {
    const r = nbr[p * 4 + k];
    if (r < 0) continue;
    const at = mcAtari(B, B.head[r]);
    if (b[r] === color ? !at : at) return true;
  }
  return false;
}

/**
 * Average final ownership over up to `count` playouts (stopping at `deadline`): +1 = White,
 * -1 = Black. Returns null if not a single playout finished.
 */
function mcOwnership(G: BadukGeo, b0: Int8Array, toMove: number, ko0: number, count: number, deadline: number): Float32Array | null {
  const nn = G.nn;
  const nbr = G.nbr;
  const own = new Float32Array(nn);
  const B = mcBoard(nn);
  const b = B.b;
  let done = 0;
  for (let it = 0; it < count; it++) {
    if ((it & 7) === 7 && Date.now() > deadline) break;
    b.fill(0);
    B.ne = 0;
    for (let p = 0; p < nn; p++) {
      B.where[p] = B.ne;
      B.empt[B.ne++] = p;
    }
    for (let p = 0; p < nn; p++) {
      const v = b0[p];
      if (v !== 0) mcPlay(G, B, p, v);
    }
    let color = toMove;
    let ko = ko0;
    let passes = 0;
    let last = -1;
    const limit = nn * 3;
    for (let mv = 0; mv < limit && passes < 2; mv++) {
      const opp = 3 - color;
      let move = -1;
      if (last >= 0) {
        const hl = B.head[last];
        if (mcAtari(B, hl)) {
          const L = B.lsum[hl] / B.plib[hl];
          if (mcGood(G, B, L, color, ko)) move = L;
        }
        for (let k = 0; k < 4 && move < 0; k++) {
          const r = nbr[last * 4 + k];
          if (r < 0 || b[r] !== color) continue;
          const h = B.head[r];
          if (!mcAtari(B, h)) continue;
          const L = B.lsum[h] / B.plib[h];
          if (mcRand(2) === 0 && mcGood(G, B, L, color, ko)) move = L;
        }
      }
      if (move < 0) {
        const ne = B.ne;
        let i = ne > 0 ? mcRand(ne) : 0;
        for (let t = 0; t < ne; t++) {
          const p = B.empt[i];
          if (mcGood(G, B, p, color, ko)) {
            move = p;
            break;
          }
          i = i + 1 === ne ? 0 : i + 1;
        }
      }
      if (move < 0) {
        passes++;
        last = -1;
        ko = -1;
        color = opp;
        continue;
      }
      passes = 0;
      mcPlay(G, B, move, color);
      ko = mcKoOut;
      last = move;
      color = opp;
    }
    for (let p = 0; p < nn; p++) {
      const v = b[p];
      if (v === 2) own[p] += 1;
      else if (v === 1) own[p] -= 1;
      else {
        let w = 0;
        let k2 = 0;
        for (let k = 0; k < 4; k++) {
          const r = nbr[p * 4 + k];
          if (r < 0) continue;
          if (b[r] === 2) w++;
          else if (b[r] === 1) k2++;
        }
        if (w > 0 && k2 === 0) own[p] += 1;
        else if (k2 > 0 && w === 0) own[p] -= 1;
      }
    }
    done++;
  }
  if (done === 0) return null;
  for (let p = 0; p < nn; p++) own[p] /= done;
  return own;
}

// --- candidate generation ---

interface BadukCand {
  p: number;
  /** heuristic (shape/tactics/opening) part */
  h: number;
  /** evaluation gain vs. passing, in points, from the mover's view */
  gain: number;
  /** raw area gain (as the final scorer counts) */
  raw: number;
  captured: number;
  score: number;
  next: Int8Array;
  ko: number;
}

interface GenOptions {
  color: 1 | 2;
  ko: number;
  lastMove: number;
  moveCount: number;
  profile: BadukAIProfile;
  /** exact ko check against the real previous position (root only) */
  rootState: BadukState | null;
  useEval: boolean;
  /** stop generating after this time (0 = never); sets genTruncated */
  deadline: number;
}

let genTruncated = false;

function generateCandidates(E: EvalCtx | null, b: Int8Array, o: GenOptions): BadukCand[] {
  const G = badukGeo(Math.round(Math.sqrt(b.length)));
  const n = G.n;
  const nn = G.nn;
  const color = o.color;
  const opp = 3 - color;
  const sign = color === 2 ? 1 : -1;
  const profile = o.profile;
  const tw = profile.territoryWeight;
  const evalOn = o.useEval && E !== null && tw > 0;
  const passEval = evalOn ? sign * evaluatePosition(E!, b, opp) : 0;
  const rawBefore = tw > 0 ? sign * rawAreaFlat(G, b) : 0;
  const rawShare = Math.min(1, Math.max(0, (o.moveCount - 90) / 140));
  const opening = o.moveCount < n * 2;
  const lastR = o.lastMove >= 0 ? Math.floor(o.lastMove / n) : -100;
  const lastC = o.lastMove >= 0 ? o.lastMove % n : -100;

  // empty corners / sides early in the game
  const zoneEmpty = new Uint8Array(9);
  if (o.moveCount < 30 && n >= 13) {
    const zoneOf = (r: number, c: number) =>
      (r < 6 ? 0 : r > n - 7 ? 2 : 1) * 3 + (c < 6 ? 0 : c > n - 7 ? 2 : 1);
    zoneEmpty.fill(1);
    for (let p = 0; p < nn; p++) if (b[p] !== 0) zoneEmpty[zoneOf(Math.floor(p / n), p % n)] = 0;
  }

  genTruncated = false;
  const out: BadukCand[] = [];
  const libsBefore = new Int16Array(4);
  const stampsBefore = new Int32Array(4);
  const sizeBefore = new Int16Array(4);
  for (let p = 0; p < nn; p++) {
    if (o.deadline > 0 && (p & 15) === 0 && Date.now() > o.deadline) {
      genTruncated = true;
      break;
    }
    if (b[p] !== 0 || p === o.ko) continue;
    const next = b.slice();
    const captured = playFlat(G, next, p, color);
    if (captured < 0) continue;
    const ko = playKo;
    if (captured === 0 && isTrueEyeFlat(G, b, p, color)) continue;
    const r = Math.floor(p / n);
    const c = p % n;
    if (o.rootState && captured === 1) {
      const sim = simulateBadukMove(o.rootState.board, r, c, 2, o.rootState.previousBoardHash);
      if (!sim.valid) continue;
    }
    const ownLibs = scanString(G, next, p);

    let score = 0;
    if (captured > 0) score += 180 + captured * 95;

    // neighbouring strings before the move
    let ownAdj = 0;
    let oppAdj = 0;
    let savedAtari = 0;
    let nStamps = 0;
    for (let k = 0; k < 4; k++) {
      const q = G.nbr[p * 4 + k];
      if (q < 0 || b[q] !== color) continue;
      ownAdj++;
      let dup = false;
      for (let i = 0; i < nStamps; i++) if (G.mark[q] === stampsBefore[i]) dup = true;
      if (dup) continue;
      const libs = scanString(G, b, q);
      stampsBefore[nStamps] = stampCounter;
      libsBefore[nStamps] = libs;
      sizeBefore[nStamps] = scanCount;
      nStamps++;
      if (libs === 1 && ownLibs >= 2) savedAtari += scanCount;
    }
    // opponent strings after the move
    let putOppInAtari = 0;
    const seenOpp: number[] = [];
    for (let k = 0; k < 4; k++) {
      const q = G.nbr[p * 4 + k];
      if (q < 0) continue;
      if (b[q] === opp) oppAdj++;
      if (next[q] !== opp) continue;
      let dup = false;
      for (const s of seenOpp) if (G.mark[q] === s) dup = true;
      if (dup) continue;
      const libs = scanString(G, next, q);
      seenOpp.push(stampCounter);
      if (libs === 1) putOppInAtari += scanCount;
      else if (libs === 2) score += 18;
    }
    if (savedAtari > 0) score += 140 + savedAtari * 55;
    if (putOppInAtari > 0) score += 85 + putOppInAtari * 30;
    if (ownLibs === 1 && captured === 0) score -= 130;
    else score += Math.min(ownLibs, 4) * 9;

    let diagOwn = 0;
    let diagOpp = 0;
    for (let k = 0; k < 4; k++) {
      const q = G.diag[p * 4 + k];
      if (q < 0) continue;
      if (b[q] === color) diagOwn++;
      else if (b[q] === opp) diagOpp++;
    }
    if (oppAdj >= 1 && ownAdj >= 1) score += 24;
    if (oppAdj >= 2 && captured === 0 && ownLibs >= 2) score += 32;
    if (diagOwn >= 1 && ownAdj === 0) score += 16;
    if (diagOpp >= 1 && o.moveCount < n * 4) score += 12;

    const edgeDist = G.edge[p];
    if (opening) {
      if (n === 19 && (r === 3 || r === 9 || r === 15) && (c === 3 || c === 9 || c === 15)) score += 55;
      if (edgeDist === 2 || edgeDist === 3) score += 26;
      else if (edgeDist === 0) score -= 32;
      else if (edgeDist === 1) score -= 12;
    } else if (edgeDist === 0 && oppAdj === 0) score -= 18;
    if (o.moveCount < 30 && n >= 13 && (edgeDist === 2 || edgeDist === 3)) {
      const zr = r < 6 ? 0 : r > n - 7 ? 2 : 1;
      const zc = c < 6 ? 0 : c > n - 7 ? 2 : 1;
      const zone = zr * 3 + zc;
      if (zoneEmpty[zone]) score += zone === 4 ? 0 : zr !== 1 && zc !== 1 ? 45 : 14;
    }

    if (lastR >= 0) {
      const dist = Math.abs(r - lastR) + Math.abs(c - lastC);
      if (dist >= 1 && dist <= 3) score += (4 - dist) * profile.localWeight;
    }

    const h = score;
    score *= profile.heuristicWeight;
    let gain = 0;
    let raw = 0;
    if (tw > 0) {
      raw = sign * rawAreaFlat(G, next) - rawBefore;
      if (evalOn) {
        gain = sign * evaluatePosition(E!, next, opp) - passEval;
        score += tw * (gain * (1 - 0.5 * rawShare) + raw * 0.5 * rawShare);
      } else {
        score += tw * raw;
      }
    }
    out.push({ p, h, gain, raw, captured, score, next, ko });
  }
  out.sort((a, b2) => b2.score - a.score);
  return out;
}

/** Baseline-style safety look-ahead: own strings left in atari after the move. */
function atariRisk(G: BadukGeo, b: Int8Array, color: number): number {
  const visited = new Uint8Array(G.nn);
  let risk = 0;
  for (let p = 0; p < G.nn; p++) {
    if (b[p] !== color || visited[p]) continue;
    const nl = scanString(G, b, p);
    for (let i = 0; i < scanCount; i++) visited[G.gStones[i]] = 1;
    if (nl === 1) risk += 70 + scanCount * 40;
    else if (nl === 2 && scanCount >= 3) risk += 12;
  }
  return risk;
}

/** Late game: an enemy string sitting in our area that the final count would still credit. */
function cleanupMove(
  G: BadukGeo,
  b: Int8Array,
  color: number,
  cands: BadukCand[],
  own: Float32Array | null = null
): BadukCand | null {
  const opp = 3 - color;
  const sign = color === 2 ? 1 : -1;
  const legal = new Map<number, BadukCand>();
  for (const cand of cands) legal.set(cand.p, cand);
  // influence map with the current stones
  const est = (p: number) => {
    let s = 0;
    const end = G.kStart[p + 1];
    for (let k = G.kStart[p]; k < end; k++) {
      const v = b[G.kPt[k]];
      if (v !== 0) s += (v === 2 ? 1 : -1) * G.kW[k];
    }
    return s * sign;
  };
  const visited = new Uint8Array(G.nn);
  let best: BadukCand | null = null;
  let bestKey = Infinity;
  for (let p = 0; p < G.nn; p++) {
    if (b[p] !== opp || visited[p]) continue;
    const nl = scanString(G, b, p);
    const ns = scanCount;
    const libs = Array.from(G.gLibs.slice(0, nl));
    let infl = 0;
    for (let i = 0; i < ns; i++) {
      visited[G.gStones[i]] = 1;
      infl += est(G.gStones[i]);
    }
    if (own) {
      // the playouts say this string dies: it must actually be taken off before the count
      let o = 0;
      for (let i = 0; i < ns; i++) o += own[G.gStones[i]];
      if ((sign * o) / ns < 0.5) continue;
    } else if (ns > 8 || infl / ns < 1.2) continue; // only small strings deep in our sphere
    for (const L of libs) {
      const cand = legal.get(L);
      if (!cand) continue;
      const myLibs = scanString(G, cand.next, L);
      if (myLibs < 2 && cand.captured === 0) continue;
      const key = nl * 10 - cand.captured;
      if (key < bestKey) {
        bestKey = key;
        best = cand;
      }
    }
  }
  return best;
}

/**
 * @param inner internal flag kept for API compatibility: plain greedy choice
 *              (no randomness, no search).
 */
export function computeBadukAIMove(state: BadukState, inner = false): BadukCoord | 'pass' {
  if (state.status !== 'playing' || state.turn !== 2) return 'pass';
  const started = Date.now();
  const n = state.board.length;
  const G = badukGeo(n);
  const profile = badukAIProfile(state.rank ?? DEFAULT_RANK);
  const deadline = started + profile.timeMs;
  const hardDeadline = started + profile.timeMs * 1.3;
  const b = new Int8Array(G.nn);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) b[r * n + c] = state.board[r][c];
  const moveCount = state.moveLog.length;
  const lastMove = state.lastMove ? state.lastMove.row * n + state.lastMove.col : -1;
  const E: EvalCtx = {
    G,
    budget: profile.tactics,
    cache: new Map(),
    sealMax: Math.min(80, 20 + Math.floor(moveCount / 3)),
    spent: 0,
    cap: profile.tactics * 500,
    own: null,
    rootLib: null,
    deadT: 0.5,
  };
  // 단: Monte-Carlo ownership once the opening is over (at most ~35% of the time budget)
  if (profile.playouts > 0 && moveCount >= 20) {
    E.own = mcOwnership(G, b, 2, -1, profile.playouts, started + profile.timeMs * 0.35);
    if (E.own) {
      const rootLib = new Uint8Array(G.nn);
      for (let p = 0; p < G.nn; p++) {
        if (b[p] === 0 || rootLib[p] !== 0) continue;
        const nl = Math.max(1, Math.min(255, scanString(G, b, p)));
        for (let i = 0; i < scanCount; i++) rootLib[G.gStones[i]] = nl;
      }
      E.rootLib = rootLib;
    }
  }
  const toCoord = (p: number): BadukCoord => ({ row: Math.floor(p / n), col: p % n });

  const cands = generateCandidates(E, b, {
    color: 2,
    ko: -1,
    lastMove,
    moveCount,
    profile,
    rootState: state,
    useEval: true,
    deadline: 0,
  });
  if (cands.length === 0) return 'pass';

  if (profile.safety > 0) {
    for (const cand of cands.slice(0, 12)) cand.score -= atariRisk(G, cand.next, 2) * profile.safety;
    cands.sort((a, b2) => b2.score - a.score);
  }
  let best = cands[0];

  // --- passing ---
  const liveScore = scoreBadukBoard(state.board, state.komi);
  const ahead = liveScore.whiteTotal > liveScore.blackTotal;
  if (profile.territoryWeight <= 0) {
    if (state.consecutivePasses >= 1 && ((ahead && best.score < 65) || best.score < 22)) return 'pass';
    if (moveCount > n * n * 0.72 && best.score < 12) return 'pass';
  } else {
    // the opponent passed and the count already favours us: end the game
    if (state.consecutivePasses >= 1 && ahead) return 'pass';
    const useful = (cand: BadukCand) => cand.captured > 0 || cand.raw > 0 || cand.gain > 0.6;
    if (moveCount > n * n * 0.4 && !cands.slice(0, 5).some(useful)) {
      const clean = profile.tactics > 0 ? cleanupMove(G, b, 2, cands, E.own) : null;
      if (clean) return toCoord(clean.p);
      if (state.consecutivePasses >= 1 || moveCount > n * n * 0.55) return 'pass';
    }
  }

  if (inner) return toCoord(best.p);

  // --- 단: two-ply search over the leading candidates ---
  if (profile.readDepth > 0) {
    const width = Math.min(profile.readDepth, cands.length);
    const replyWidth = profile.replyWidth;
    let bestValue = -Infinity;
    for (let i = 0; i < width; i++) {
      if (i >= 2 && Date.now() > deadline) break;
      const cand = cands[i];
      const replies = generateCandidates(E, cand.next, {
        color: 1,
        ko: cand.ko,
        lastMove: cand.p,
        moveCount: moveCount + 1,
        profile,
        rootState: null,
        useEval: true,
        deadline: hardDeadline,
      });
      if (genTruncated) break;
      let worst = evaluatePosition(E, cand.next, 2); // as if Black tenukis/passes
      for (const rep of replies.slice(0, replyWidth)) {
        const v = evaluatePosition(E, rep.next, 2);
        if (v < worst) worst = v;
      }
      const value = worst * profile.territoryWeight + cand.h * 0.35 * profile.heuristicWeight;
      if (value > bestValue) {
        bestValue = value;
        best = cand;
      }
    }
    return toCoord(best.p);
  }

  // Careless move: any reasonable point (weak ranks only)
  if (Math.random() < profile.blunder) {
    const sane = cands.filter((cand) => cand.score > -40);
    const from = sane.length > 0 ? sane : cands;
    return toCoord(from[Math.floor(Math.random() * from.length)].p);
  }

  // Considered move: sample among the best few, biased toward the top
  const pool = cands.slice(0, profile.pool).filter((cand) => cand.score >= best.score - profile.tolerance);
  if (pool.length > 1) return toCoord(pool[Math.floor(Math.random() * Math.random() * pool.length)].p);
  return toCoord(best.p);
}
