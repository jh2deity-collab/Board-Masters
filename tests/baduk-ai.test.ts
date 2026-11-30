import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyBadukMove,
  createInitialBadukState,
  passBadukTurn,
  simulateBadukMove,
  type BadukCell,
  type BadukState,
} from '../src/engines/baduk.ts';
import { computeBadukAIMove } from '../src/engines/badukAi.ts';

/** A state with the given stones ('X' Black, 'O' White, '.' empty) and White to move. */
function fromRows(rows: string[], rank = 26, moveCount = 0): BadukState {
  const s = createInitialBadukState(rank);
  const board: BadukCell[][] = s.board.map((row, r) =>
    row.map((_, c) => {
      const ch = rows[r]?.[c] ?? '.';
      return ch === 'X' ? 1 : ch === 'O' ? 2 : 0;
    })
  );
  const moveLog = Array.from({ length: moveCount }, (_, i) => ({
    turn: i + 1,
    actor: (i % 2 === 0 ? 'player' : 'ai') as 'player' | 'ai',
    notation: '-',
  }));
  return { ...s, board, turn: 2, moveLog };
}

test('Baduk AI: captures a big string in atari', () => {
  const rows = [
    '...................',
    '...................',
    '...................',
    '...OOOO............',
    '..OXXXX............', // the only liberty of the four Black stones is H15 (row 4, col 7)
    '...OOOO............',
    '...................',
  ];
  const s = fromRows(rows, 26, 40);
  const m = computeBadukAIMove(s);
  assert.notEqual(m, 'pass');
  if (m === 'pass') return;
  assert.deepEqual(m, { row: 4, col: 7 });
});

test('Baduk AI: every rank returns a legal move in the opening', () => {
  let s = createInitialBadukState(0);
  s = applyBadukMove(s, 3, 3).state;
  for (const rank of [0, 9, 17, 18, 22, 26]) {
    const m = computeBadukAIMove({ ...s, rank });
    assert.notEqual(m, 'pass', `rank ${rank} passed in the opening`);
    if (m === 'pass') continue;
    assert.ok(simulateBadukMove(s.board, m.row, m.col, 2, s.previousBoardHash).valid);
  }
});

test('Baduk AI: top rank plays legal moves against itself within the time budget', () => {
  // Short self-play smoke test (both sides use the engine via colour swap).
  let s = createInitialBadukState(26);
  const flip = (st: BadukState): BadukState => ({
    ...st,
    board: st.board.map((row) => row.map((v) => (v === 0 ? 0 : ((3 - v) as BadukCell)))),
    turn: 2,
    komi: -st.komi,
    previousBoardHash: st.previousBoardHash
      ? st.previousBoardHash.replace(/[12]/g, (x) => (x === '1' ? '2' : '1'))
      : null,
  });
  let maxMs = 0;
  for (let i = 0; i < 24 && s.status === 'playing'; i++) {
    const view = s.turn === 2 ? s : flip(s);
    const t0 = Date.now();
    const m = computeBadukAIMove(view);
    maxMs = Math.max(maxMs, Date.now() - t0);
    if (m === 'pass') s = passBadukTurn(s).state;
    else {
      const res = applyBadukMove(s, m.row, m.col);
      assert.equal(res.error, undefined, `illegal AI move ${m.row},${m.col}`);
      s = res.state;
    }
  }
  assert.ok(maxMs < 3000, `slowest move took ${maxMs} ms`);
});

test('Baduk AI: does not fill its own eyes and passes when nothing is left', () => {
  // White owns the left side with two clear eyes; Black owns the right; the border is closed.
  const rows: string[] = [];
  for (let r = 0; r < 19; r++) {
    let line = '';
    for (let c = 0; c < 19; c++) line += c < 9 ? (c === 8 ? 'O' : '.') : c === 9 ? 'X' : '.';
    rows.push(line);
  }
  // fill White's area except two eyes, Black's area except two eyes
  const grid = rows.map((l) => l.split(''));
  for (let r = 0; r < 19; r++) {
    for (let c = 0; c < 8; c++) grid[r][c] = 'O';
    for (let c = 10; c < 19; c++) grid[r][c] = 'X';
  }
  grid[2][2] = '.';
  grid[15][4] = '.';
  grid[3][14] = '.';
  grid[14][16] = '.';
  let s = fromRows(grid.map((l) => l.join('')), 26, 300);
  s = { ...s, consecutivePasses: 1 };
  const m = computeBadukAIMove(s);
  assert.equal(m, 'pass');
});
