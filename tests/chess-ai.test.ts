import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyChessMove,
  createInitialChessState,
  type ChessCoord,
  type ChessState,
} from '../src/engines/chess.ts';
import { computeChessAIMove } from '../src/engines/chessAi.ts';
import { CHESS_LEVEL_MAX } from '../src/engines/chessRank.ts';

const sq = (s: string): ChessCoord => ({ row: 8 - Number(s[1]), col: s.charCodeAt(0) - 97 });

function play(level: number, moves: string[]): ChessState {
  let s = createInitialChessState(level);
  for (const mv of moves) {
    const r = applyChessMove(s, sq(mv.slice(0, 2)), sq(mv.slice(2, 4)));
    assert.equal(r.error, undefined, mv);
    s = r.state;
  }
  return s;
}

test('Chess AI: finds mate in one at the top level', () => {
  // 1. f3 e5 2. g4 — Qh4#
  const s = play(CHESS_LEVEL_MAX, ['f2f3', 'e7e5', 'g2g4']);
  const m = computeChessAIMove(s);
  assert.ok(m);
  const after = applyChessMove(s, m.from, m.to, m.promotion);
  assert.equal(after.error, undefined);
  assert.equal(after.state.status, 'loss', 'Black should deliver checkmate');
});

test('Chess AI: wins a hanging queen at the top level', () => {
  // 1. e4 d5 2. Qg4?? — Bxg4
  const s = play(CHESS_LEVEL_MAX, ['e2e4', 'd7d5', 'd1g4']);
  const m = computeChessAIMove(s);
  assert.ok(m);
  assert.deepEqual(m.to, sq('g4'));
});

test('Chess AI: every level produces legal moves', () => {
  for (const level of [0, 6, 12, 18, CHESS_LEVEL_MAX]) {
    let s = play(level, ['e2e4']);
    for (let i = 0; i < 3 && s.status === 'playing'; i++) {
      const m = computeChessAIMove(s);
      assert.ok(m, `level ${level}`);
      const r = applyChessMove(s, m.from, m.to, m.promotion);
      assert.equal(r.error, undefined, `level ${level}`);
      s = r.state;
      // White replies with its first legal-looking developing move.
      if (s.status !== 'playing') break;
      const w = applyChessMove(s, sq(['g1', 'b1', 'd2'][i]), sq(['f3', 'c3', 'd3'][i]));
      if (w.error) break;
      s = w.state;
    }
  }
});
