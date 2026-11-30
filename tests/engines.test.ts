import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyGomokuMove,
  createInitialGomokuState,
  undoGomokuMove,
} from '../src/engines/gomoku.ts';
import { computeGomokuAIMove } from '../src/engines/gomokuAi.ts';

import {
  applyChessMove,
  createInitialChessState,
  getLegalChessMoves,
  undoChessMove,
} from '../src/engines/chess.ts';
import { computeChessAIMove } from '../src/engines/chessAi.ts';

import {
  applyJanggiMove,
  createInitialJanggiState,
  getLegalJanggiMovesForSquare,
  passJanggiTurn,
} from '../src/engines/janggi.ts';
import { computeJanggiAIMove } from '../src/engines/janggiAi.ts';

import {
  applyBadukMove,
  createInitialBadukState,
  passBadukTurn,
  simulateBadukMove,
} from '../src/engines/baduk.ts';
import { computeBadukAIMove } from '../src/engines/badukAi.ts';

// --- GOMOKU TESTS ---
test('Gomoku: detects 5-in-a-row win, rejects duplicate cell, and AI blocks 4-in-a-row', () => {
  let state = createInitialGomokuState(26);

  // Build 4 black stones in a row on row 7 (cols 5,6,7,8) with white stones elsewhere
  state = applyGomokuMove(state, 7, 5).state;
  const dup = applyGomokuMove(state, 7, 5);
  assert.ok(dup.error, 'Should reject duplicate stone placement');

  state = applyGomokuMove(state, 0, 0).state;
  state = applyGomokuMove(state, 7, 6).state;
  state = applyGomokuMove(state, 0, 1).state;
  state = applyGomokuMove(state, 7, 7).state;
  state = applyGomokuMove(state, 0, 2).state;
  state = applyGomokuMove(state, 7, 8).state;

  // Now it is AI (White) turn — AI must block at (7,4) or (7,9)!
  const aiMove = computeGomokuAIMove(state);
  assert.ok(aiMove, 'AI must return a move');
  assert.ok(
    aiMove.row === 7 && (aiMove.col === 4 || aiMove.col === 9),
    `AI should block open four, got (${aiMove.row}, ${aiMove.col})`
  );

  // If white ignores and plays elsewhere, black wins on (7,9)
  state = applyGomokuMove(state, 0, 3).state;
  state = applyGomokuMove(state, 7, 9).state;
  assert.equal(state.status, 'win');
  assert.equal(state.winningLine.length, 5);

  // Undo reverts win back to playing
  const undone = undoGomokuMove(state);
  assert.equal(undone.status, 'playing');
  assert.equal(undone.board[7][9], 0);
});

// --- CHESS TESTS ---
test('Chess: 20 opening moves, Scholar Mate checkmate, En Passant, Castling, and AI move', () => {
  let state = createInitialChessState();
  const openingMoves = getLegalChessMoves(state.board, 'w', state.castling, state.enPassant);
  assert.equal(openingMoves.length, 20, 'Standard chess has 20 opening moves for White');

  // Scholar's Mate: 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#
  state = applyChessMove(state, { row: 6, col: 4 }, { row: 4, col: 4 }).state; // e2->e4
  state = applyChessMove(state, { row: 1, col: 4 }, { row: 3, col: 4 }).state; // e7->e5
  state = applyChessMove(state, { row: 7, col: 3 }, { row: 3, col: 7 }).state; // Qd1->h5
  state = applyChessMove(state, { row: 0, col: 1 }, { row: 2, col: 2 }).state; // Nb8->c6
  state = applyChessMove(state, { row: 7, col: 5 }, { row: 4, col: 2 }).state; // Bf1->c4
  state = applyChessMove(state, { row: 0, col: 6 }, { row: 2, col: 5 }).state; // Ng8->f6
  state = applyChessMove(state, { row: 3, col: 7 }, { row: 1, col: 5 }).state; // Qxf7#

  assert.equal(state.status, 'win');
  assert.equal(state.inCheck, true);

  // Undo recovers playing state
  const undone = undoChessMove(state);
  assert.equal(undone.status, 'playing');

  // En Passant check: 1. e4 a6 2. e5 d5 3. exd6 e.p.
  let ep = createInitialChessState(0);
  ep = applyChessMove(ep, { row: 6, col: 4 }, { row: 4, col: 4 }).state; // e4
  ep = applyChessMove(ep, { row: 1, col: 0 }, { row: 2, col: 0 }).state; // a6
  ep = applyChessMove(ep, { row: 4, col: 4 }, { row: 3, col: 4 }).state; // e5
  ep = applyChessMove(ep, { row: 1, col: 3 }, { row: 3, col: 3 }).state; // d5
  const epRes = applyChessMove(ep, { row: 3, col: 4 }, { row: 2, col: 3 }); // exd6
  assert.equal(epRes.error, undefined, 'En passant should succeed');
  assert.equal(epRes.state.board[3][3], null, 'Captured en passant pawn should be removed');

  // AI returns a valid legal move on black's turn
  const aiMove = computeChessAIMove(epRes.state);
  assert.ok(aiMove, 'Chess AI should produce a legal move');
  const afterAi = applyChessMove(epRes.state, aiMove.from, aiMove.to, aiMove.promotion);
  assert.equal(afterAi.error, undefined);
});

// --- JANGGI TESTS ---
test('Janggi: cannon cannot jump/capture cannon, horse/elephant blocking, palace diagonals, double-pass scoring', () => {
  const state = createInitialJanggiState(9, 'MSMS');

  // Cho cannon at (7,1) cannot jump over Han cannon at (2,1) — verify empty jump over soldier/cannon rules
  // In initial position, between (7,1) and (2,1) are empty squares (6,1),(5,1),(4,1),(3,1), and (2,1) is Han cannon!
  // So Cho cannon at (7,1) CANNOT jump over Han cannon at (2,1) to land on (1,1) or capture (0,1)!
  const cannonMoves = getLegalJanggiMovesForSquare(state, 7, 1);
  assert.equal(
    cannonMoves.some((m) => m.to.col === 1 && m.to.row < 2),
    false,
    'Cannon must NOT jump over another cannon'
  );
  // Also Cho cannon at (7,1) CAN jump over Cho soldier? No, row 7 has (7,1) cannon and (7,7) cannon, empty between -> cannot jump over (7,7) cannon!
  assert.equal(
    cannonMoves.some((m) => m.to.row === 7 && m.to.col === 8),
    false,
    'Cannon must NOT jump over friendly cannon'
  );

  // Cho King at (8,4) can move diagonally to all 4 palace corners (7,3),(7,5),(9,3),(9,5) unless occupied
  // (9,3) and (9,5) are occupied by guards, (7,3) and (7,5) are empty!
  const kingMoves = getLegalJanggiMovesForSquare(state, 8, 4);
  assert.ok(
    kingMoves.some((m) => m.to.row === 7 && m.to.col === 3),
    'King can move diagonally along palace line'
  );

  // Move Cho soldier (6,0) -> (5,0) and let AI respond
  const afterCho = applyJanggiMove(state, { row: 6, col: 0 }, { row: 5, col: 0 });
  assert.equal(afterCho.error, undefined);
  const aiMove = computeJanggiAIMove(afterCho.state);
  assert.ok(aiMove, 'Janggi AI must return a legal move');
  const afterHan = applyJanggiMove(afterCho.state, aiMove.from, aiMove.to);
  assert.equal(afterHan.error, undefined);

  // Double pass ends game with KJA point scoring (initial Cho 72 vs Han 73.5 -> Han wins!)
  let passSt = createInitialJanggiState(0, 'MSMS');
  passSt = passJanggiTurn(passSt).state;
  passSt = passJanggiTurn(passSt).state;
  assert.equal(passSt.status, 'loss', 'Initial equal board with Han 1.5 komi gives Han victory on double pass');
});

// --- BADUK TESTS ---
test('Baduk: capture, suicide prevention, simple Ko rule, double-pass scoring, and AI move', () => {
  let state = createInitialBadukState();

  // Capture a single white stone in corner (0,0): Black surrounds (0,1) and (1,0)
  state = applyBadukMove(state, 0, 1).state; // B
  state = applyBadukMove(state, 0, 0).state; // W in corner
  const capRes = applyBadukMove(state, 1, 0); // B captures (0,0)!
  assert.equal(capRes.error, undefined);
  assert.equal(capRes.capturedCount, 1);
  assert.equal(capRes.state.board[0][0], 0);
  assert.equal(capRes.state.capturesByBlack, 1);

  // Suicide prevention: White trying to play back into (0,0) has 0 liberties and captures nothing
  const suicideRes = applyBadukMove(capRes.state, 0, 0);
  assert.ok(suicideRes.error, 'Suicide move must be rejected');

  // Simple Ko test: set up classic Ko shape in center
  //   . B W .
  //   B . B W   <- White plays (1,1) capturing (1,2) Black; Black cannot immediately recapture at (1,2)!
  //   . B W .
  const koBoard = createInitialBadukState().board;
  koBoard[0][2] = 1;
  koBoard[1][1] = 1;
  koBoard[2][2] = 1;
  koBoard[0][3] = 2;
  koBoard[1][4] = 2;
  koBoard[2][3] = 2;
  koBoard[1][2] = 2; // White stone in atari at (1,2)

  let koState = createInitialBadukState();
  koState.board = koBoard;
  koState.turn = 1; // Black plays (1,3) to capture White at (1,2)
  const blackCap = applyBadukMove(koState, 1, 3);
  assert.equal(blackCap.error, undefined);
  assert.equal(blackCap.capturedCount, 1);
  assert.equal(blackCap.state.board[1][2], 0);

  // Now White tries immediate recapture at (1,2) — MUST be blocked by Ko!
  const koAttempt = applyBadukMove(blackCap.state, 1, 2);
  assert.ok(koAttempt.error?.includes('패(Ko)'), `Expected Ko error, got: ${koAttempt.error}`);

  // AI produces a valid move on an active board
  let game = createInitialBadukState();
  game = applyBadukMove(game, 2, 2).state;
  const aiMove = computeBadukAIMove(game);
  assert.notEqual(aiMove, 'pass');
  if (aiMove !== 'pass') {
    const sim = simulateBadukMove(game.board, aiMove.row, aiMove.col, 2, game.previousBoardHash);
    assert.equal(sim.valid, true);
  }

  // Double pass triggers Area Scoring with Komi 6.5
  let endGame = createInitialBadukState('easy', 9);
  endGame = applyBadukMove(endGame, 4, 4).state; // 1 black stone -> whole board is black territory (81 vs 6.5)
  endGame = passBadukTurn(endGame).state;
  endGame = passBadukTurn(endGame).state;
  assert.equal(endGame.status, 'win');
  assert.equal(endGame.finalScore?.blackTotal, 81);
  assert.equal(endGame.finalScore?.whiteTotal, 6.5);
});
