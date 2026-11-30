import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyJanggiMove,
  createInitialJanggiState,
  type JanggiPiece,
  type JanggiState,
} from '../src/engines/janggi.ts';
import { computeJanggiAIMove } from '../src/engines/janggiAi.ts';
import { RANK_MAX } from '../src/engines/rankLadder.ts';

function customState(rank: number, pieces: [number, number, JanggiPiece][]): JanggiState {
  const base = createInitialJanggiState(rank, 'MSMS');
  const board: (JanggiPiece | null)[][] = base.board.map((row) => row.map(() => null));
  for (const [r, c, p] of pieces) board[r][c] = p;
  return { ...base, board, turn: 'han', history: [], moveLog: [] };
}

const han = (type: JanggiPiece['type']): JanggiPiece => ({ side: 'han', type });
const cho = (type: JanggiPiece['type']): JanggiPiece => ({ side: 'cho', type });

test('Janggi AI: captures an undefended chariot at the top rank', () => {
  const s = customState(RANK_MAX, [
    [1, 4, han('king')],
    [0, 3, han('guard')],
    [0, 5, han('guard')],
    [0, 0, han('chariot')],
    [8, 4, cho('king')],
    [9, 3, cho('guard')],
    [9, 5, cho('guard')],
    [5, 0, cho('chariot')],
  ]);
  const m = computeJanggiAIMove(s);
  assert.ok(m);
  assert.deepEqual(m.to, { row: 5, col: 0 });
});

test('Janggi AI: delivers mate in one at the top rank', () => {
  const s = customState(RANK_MAX, [
    [1, 4, han('king')],
    [0, 3, han('guard')],
    [0, 5, han('guard')],
    [5, 0, han('chariot')],
    [9, 4, cho('king')],
    [8, 3, cho('elephant')],
    [8, 4, cho('elephant')],
    [8, 5, cho('elephant')],
  ]);
  // Sanity: Ra5-a9 (row 9) is mate under the rules.
  assert.equal(applyJanggiMove(s, { row: 5, col: 0 }, { row: 9, col: 0 }).state.status, 'loss');
  const m = computeJanggiAIMove(s);
  assert.ok(m);
  const after = applyJanggiMove(s, m.from, m.to);
  assert.equal(after.error, undefined);
  assert.equal(after.state.status, 'loss', 'Han should deliver 외통수');
});

test('Janggi AI: every rank produces legal moves', () => {
  for (const rank of [0, 9, 18, 22, RANK_MAX]) {
    let s = createInitialJanggiState(rank, 'MSMS');
    s = applyJanggiMove(s, { row: 6, col: 0 }, { row: 5, col: 0 }).state;
    const m = computeJanggiAIMove(s);
    assert.ok(m, `rank ${rank}`);
    const r = applyJanggiMove(s, m.from, m.to);
    assert.equal(r.error, undefined, `rank ${rank}`);
  }
});
