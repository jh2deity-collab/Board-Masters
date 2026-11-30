import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GOMOKU_SIZE,
  applyGomokuMove,
  createInitialGomokuState,
  type GomokuState,
} from '../src/engines/gomoku.ts';
import { computeGomokuAIMove } from '../src/engines/gomokuAi.ts';

/** Build a position from (row, col) pairs played alternately starting with Black. */
function play(moves: [number, number][], rank = 26): GomokuState {
  let s = createInitialGomokuState(rank);
  for (const [r, c] of moves) {
    const res = applyGomokuMove(s, r, c);
    assert.equal(res.error, undefined, `move ${r},${c} should be legal`);
    s = res.state;
  }
  return s;
}

test('Gomoku AI: completes its own five before blocking', () => {
  // White has four on row 3 (cols 3..6); Black has four on row 9 (cols 3..6).
  const s = play([
    [9, 3], [3, 3],
    [9, 4], [3, 4],
    [9, 5], [3, 5],
    [9, 6], [3, 6],
    [12, 12],
  ]);
  const m = computeGomokuAIMove(s);
  assert.ok(m);
  assert.equal(m.row, 3);
  assert.ok(m.col === 2 || m.col === 7, `expected a winning point, got ${m.col}`);
});

test('Gomoku AI: turns an open three into an open four (forced win) at the top rank', () => {
  // White: open three on column 10 (rows 5..7). Black has scattered, non-threatening stones.
  const s = play([
    [0, 0], [5, 10],
    [0, 4], [6, 10],
    [14, 0], [7, 10],
    [14, 14],
  ]);
  const m = computeGomokuAIMove(s);
  assert.ok(m);
  const next = applyGomokuMove(s, m.row, m.col).state;
  // after the move White must threaten five in two places (or have already won)
  let fivePoints = 0;
  for (let r = 0; r < GOMOKU_SIZE; r++) {
    for (let c = 0; c < GOMOKU_SIZE; c++) {
      if (next.board[r][c] !== 0) continue;
      const t = applyGomokuMove({ ...next, turn: 2 }, r, c).state;
      if (t.winner === 2) fivePoints++;
    }
  }
  assert.ok(fivePoints >= 2, `expected an open four, got ${fivePoints} five points`);
});

test('Gomoku AI: blocks an open three when it has no forcing play of its own', () => {
  // Black open three on row 7 (cols 6..8); White stones are harmless.
  const s = play([
    [7, 6], [0, 0],
    [7, 7], [14, 14],
    [7, 8],
  ]);
  const m = computeGomokuAIMove(s);
  assert.ok(m);
  // after White's reply Black must not be able to make an open four
  const after = applyGomokuMove(s, m.row, m.col).state;
  for (let c = 0; c < GOMOKU_SIZE; c++) {
    if (after.board[7][c] !== 0) continue;
    const t = applyGomokuMove(after, 7, c).state;
    let fives = 0;
    for (let c2 = 0; c2 < GOMOKU_SIZE; c2++) {
      if (t.board[7][c2] !== 0) continue;
      if (applyGomokuMove({ ...t, turn: 1 }, 7, c2).state.winner === 1) fives++;
    }
    assert.ok(fives < 2, `Black gets an open four at col ${c} after White plays ${m.row},${m.col}`);
  }
});

test('Gomoku AI: top rank answers within the time budget and every rank returns a legal move', () => {
  const moves: [number, number][] = [
    [7, 7], [8, 8], [7, 9], [6, 8], [9, 7],
  ];
  const s = play(moves);
  for (const rank of [0, 9, 17, 18, 26]) {
    const t0 = Date.now();
    const m = computeGomokuAIMove({ ...s, rank });
    const dt = Date.now() - t0;
    assert.ok(m, `rank ${rank} must move`);
    assert.equal(s.board[m.row][m.col], 0);
    assert.ok(dt < 2500, `rank ${rank} took ${dt} ms`);
  }
});
