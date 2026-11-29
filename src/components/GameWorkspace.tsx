import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  AppSettings,
  BoardGameId,
  Difficulty,
  GAME_CATALOG,
  GameId,
  MatchOutcome,
  MoveLogItem,
} from '../types/game';
import {
  GomokuState,
  applyGomokuMove,
  type GomokuCoord,
  createInitialGomokuState,
  formatGomokuCoord,
  undoGomokuMove,
} from '../engines/gomoku';
import {
  ChessCoord,
  ChessPieceType,
  ChessState,
  applyChessMove,
  type ChessMove,
  createInitialChessState,
  formatChessSquare,
  undoChessMove,
} from '../engines/chess';
import {
  JANGGI_FORMATION_LABELS,
  JANGGI_PIECE_LABEL,
  JanggiCoord,
  JanggiFormation,
  JanggiState,
  applyJanggiMove,
  calculateJanggiScores,
  type JanggiMove,
  createInitialJanggiState,
  passJanggiTurn,
  undoJanggiMove,
} from '../engines/janggi';
import {
  BadukState,
  applyBadukMove,
  type BadukCoord,
  createInitialBadukState,
  formatBadukCoord,
  passBadukTurn,
  resignBadukGame,
  scoreBadukBoard,
  undoBadukMove,
} from '../engines/baduk';
import { GomokuBoard } from './boards/GomokuBoard';
import { ChessBoard } from './boards/ChessBoard';

// three.js is only downloaded when a chess game is opened in 3D
const ChessBoard3D = lazy(() => import('./boards/ChessBoard3D'));
import { JanggiBoard } from './boards/JanggiBoard';
import { BadukBoard } from './boards/BadukBoard';
import {
  IconBulb,
  IconCheck,
  IconCopy,
  IconFlag,
  IconPass,
  IconRefresh,
  IconStepBack,
  IconStepForward,
  IconUndo,
} from './Icons';
import { sound } from '../utils/sound';
import { requestAIMove, type AIRequest } from '../utils/aiClient';
import type { AIMove } from '../utils/aiCompute';
import { ChessPieceSvg, JanggiPieceSvg, StoneSvg } from './pieces/Pieces';
import { ConfirmDialog, Dialog, MoveTable, PlayerPlate, ResultDialog, ReviewBar } from './game/MatchUI';
import { hintFromAIMove, hintRequestState, type Hint } from './game/hint';
import { positionAt } from './game/review';
import { RankPicker } from './game/RankPicker';
import { LEVELS } from '../engines/ladders';

type AnyGameState = GomokuState | ChessState | JanggiState | BadukState;

interface GameWorkspaceProps {
  gameId: BoardGameId;
  settings: AppSettings;
  savedSession: unknown;
  onSaveSession: (gameId: GameId, session: unknown | null) => void;
  onRecordResult: (params: {
    gameId: GameId;
    difficulty: Difficulty;
    levelLabel?: string;
    outcome: MatchOutcome;
    moves: number;
    summary: string;
  }) => void;
  onChangeJanggiFormation: (f: JanggiFormation) => void;
  onChangeRank: (gameId: GameId, rank: number) => void;
  onToast: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;
  onExit: () => void;
}

function isValidSavedSession(gameId: BoardGameId, session: unknown): boolean {
  if (!session || typeof session !== 'object') return false;
  const s = session as Record<string, unknown>;
  if (!Array.isArray(s.board) || !Array.isArray(s.moveLog) || !Array.isArray(s.history)) {
    return false;
  }
  if (s.status !== 'playing') return false;
  if (gameId === 'gomoku') return s.board.length === 15;
  if (gameId === 'chess') return s.board.length === 8 && typeof s.castling === 'object';
  if (gameId === 'janggi') return s.board.length === 10;
  if (gameId === 'baduk') return s.size === 19 && s.board.length === 19;
  return false;
}

function createFreshState(gameId: BoardGameId, settings: AppSettings): AnyGameState {
  const level = settings.rankByGame[gameId];
  switch (gameId) {
    case 'gomoku':
      return createInitialGomokuState(level);
    case 'chess':
      return createInitialChessState(level);
    case 'janggi':
      return createInitialJanggiState(level, settings.janggiFormation);
    case 'baduk':
      return createInitialBadukState(level);
  }
}

function isAITurn(gameId: BoardGameId, state: AnyGameState): boolean {
  if (state.status !== 'playing') return false;
  switch (gameId) {
    case 'gomoku':
      return (state as GomokuState).turn === 2;
    case 'chess':
      return (state as ChessState).turn === 'b';
    case 'janggi':
      return (state as JanggiState).turn === 'han';
    case 'baduk':
      return (state as BadukState).turn === 2;
  }
}

const CHESS_VALUE: Record<ChessPieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const CHESS_PIECE_NAME: Record<ChessPieceType, string> = { k: '킹', q: '퀸', r: '룩', b: '비숍', n: '나이트', p: '폰' };

/** Is a suggested move still legal on the live position? (guards against a stale answer) */
function hintIsLegal(gameId: BoardGameId, state: AnyGameState, h: Hint): boolean {
  if (h.kind === 'pass') return true;
  if (h.kind === 'point') {
    if (gameId === 'gomoku') return !applyGomokuMove(state as GomokuState, h.at.row, h.at.col).error;
    if (gameId === 'baduk') return !applyBadukMove(state as BadukState, h.at.row, h.at.col).error;
    return false;
  }
  if (gameId === 'chess') return !applyChessMove(state as ChessState, h.from, h.to, h.promotion).error;
  if (gameId === 'janggi') return !applyJanggiMove(state as JanggiState, h.from, h.to).error;
  return false;
}

/** Short Korean description of a hint for the player plate. */
function describeHint(gameId: BoardGameId, state: AnyGameState, h: Hint): string {
  if (h.kind === 'pass') return gameId === 'janggi' ? '한수쉼을 권합니다' : '패스를 권합니다';
  if (h.kind === 'point') {
    return gameId === 'baduk' ? formatBadukCoord(19, h.at.row, h.at.col) : formatGomokuCoord(h.at.row, h.at.col);
  }
  if (gameId === 'chess') {
    const p = (state as ChessState).board[h.from.row][h.from.col];
    const name = p ? `${CHESS_PIECE_NAME[p.type]} ` : '';
    return `${name}${formatChessSquare(h.from.row, h.from.col)} → ${formatChessSquare(h.to.row, h.to.col)}`;
  }
  const p = (state as JanggiState).board[h.from.row][h.from.col];
  const label = p ? JANGGI_PIECE_LABEL[p.side][p.type] : null;
  return label ? `${label.korean}(${label.hanja}) 이동` : '이동';
}

const RULES: Record<BoardGameId, string> = {
  gomoku: '흑돌(선공)로 가로·세로·대각선 중 한 방향으로 5개의 돌을 먼저 연속으로 놓으면 승리합니다.',
  chess:
    '백으로 선공합니다. 캐슬링·앙파상·폰 프로모션, 3회 동형 반복과 50수 무승부 규칙이 모두 적용됩니다.',
  janggi:
    '초(楚)가 선공합니다. 궁성 대각선 이동, 포(包)의 다리 넘기(포끼리 넘기·잡기 불가), 마·상의 멱(길막) 규칙이 반영됩니다.',
  baduk:
    '자충수와 패(Ko) 규칙이 적용됩니다. 양측이 연속으로 패스하면 덤 6.5집을 반영해 자동으로 계가합니다.',
};

export const GameWorkspace: React.FC<GameWorkspaceProps> = ({
  gameId,
  settings,
  savedSession,
  onSaveSession,
  onRecordResult,
  onChangeJanggiFormation,
  onChangeRank,
  onToast,
  onExit,
}) => {
  const [gameState, setGameState] = useState<AnyGameState>(() => {
    if (isValidSavedSession(gameId, savedSession)) {
      const saved = savedSession as AnyGameState;
      // saves from before levels existed carry only easy/medium/hard
      if (typeof saved.rank !== 'number') {
        return { ...saved, rank: LEVELS[gameId].fromDifficulty(saved.difficulty) } as AnyGameState;
      }
      return saved;
    }
    return createFreshState(gameId, settings);
  });
  const [aiThinking, setAiThinking] = useState(false);
  const [copiedLog, setCopiedLog] = useState(false);

  // 힌트: the AI's best move for the player, at full strength
  const [hint, setHint] = useState<Hint | null>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintsUsed, setHintsUsed] = useState(0);
  const hintReqRef = useRef<AIRequest | null>(null);
  // 복기: plies shown on the board (null = the live position)
  const [reviewPly, setReviewPly] = useState<number | null>(null);

  const recordedRef = useRef(false);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const restoredToastShownRef = useRef(false);

  // Notify once if an existing localStorage session was resumed
  useEffect(() => {
    if (!restoredToastShownRef.current && isValidSavedSession(gameId, savedSession)) {
      restoredToastShownRef.current = true;
      onToast('info', `저장된 ${GAME_CATALOG[gameId].name} 대국을 이어서 진행합니다.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the live game's level in step with the picker
  const activeRank = settings.rankByGame[gameId];
  useEffect(() => {
    setGameState((prev) =>
      prev.rank === activeRank
        ? prev
        : ({ ...prev, rank: activeRank, difficulty: LEVELS[gameId].toDifficulty(activeRank) } as AnyGameState)
    );
  }, [gameId, activeRank]);

  // Persist active in-progress session to localStorage
  useEffect(() => {
    if (gameState.status === 'playing' && gameState.moveLog.length > 0) {
      onSaveSession(gameId, gameState);
    } else {
      onSaveSession(gameId, null);
    }
  }, [gameId, gameState, onSaveSession]);

  // Record finished match outcome once
  useEffect(() => {
    if (gameState.status !== 'playing' && !recordedRef.current) {
      recordedRef.current = true;
      const outcome: MatchOutcome = gameState.status;
      if (outcome === 'win') sound.play('win');
      else if (outcome === 'loss') sound.play('lose');

      const summary =
        'endReason' in gameState && gameState.endReason
          ? gameState.endReason
          : outcome === 'win'
            ? `${GAME_CATALOG[gameId].name} 승리`
            : outcome === 'loss'
              ? `${GAME_CATALOG[gameId].name} 패배`
              : `${GAME_CATALOG[gameId].name} 무승부`;

      onRecordResult({
        gameId,
        difficulty: gameState.difficulty,
        levelLabel: LEVELS[gameId].label(gameState.rank),
        outcome,
        moves: gameState.moveLog.length,
        summary,
      });
    }
  }, [gameId, gameState, onRecordResult]);

  // A hint belongs to one position: drop it (and any pending search) once the game moves on
  const livePly = gameState.moveLog.length;
  const liveStatus = gameState.status;
  useEffect(() => {
    hintReqRef.current?.cancel();
    hintReqRef.current = null;
    setHintBusy(false);
    setHint(null);
  }, [livePly, liveStatus]);
  useEffect(() => () => hintReqRef.current?.cancel(), []);

  // Undo can shorten the game below the reviewed move
  useEffect(() => {
    setReviewPly((p) => (p !== null && p >= livePly ? null : p));
  }, [livePly]);

  // Auto-scroll move log
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [gameState.moveLog.length]);

  // Orchestrate AI move with safe cancellation
  const aiTurnNow = isAITurn(gameId, gameState);
  useEffect(() => {
    if (!aiTurnNow) {
      setAiThinking(false);
      return;
    }

    let cancelled = false;
    setAiThinking(true);
    const startedAt = Date.now();
    const request = requestAIMove(gameId, gameState);

    const applyAIMove = (move: AIMove) => {
      if (gameId === 'gomoku') {
        const st = gameState as GomokuState;
        const m = move as GomokuCoord | null;
        if (m) {
          setGameState(applyGomokuMove(st, m.row, m.col).state);
          sound.play('place');
        }
      } else if (gameId === 'chess') {
        const st = gameState as ChessState;
        const m = move as ChessMove | null;
        if (m) {
          const res = applyChessMove(st, m.from, m.to, m.promotion);
          setGameState(res.state);
          if (res.state.inCheck) sound.play('check');
          else if (m.captured) sound.play('capture');
          else sound.play('place');
        }
      } else if (gameId === 'janggi') {
        const st = gameState as JanggiState;
        const m = move as JanggiMove | null;
        if (m) {
          const res = applyJanggiMove(st, m.from, m.to);
          setGameState(res.state);
          if (res.warning) onToast('warning', res.warning);
          if (res.state.inCheck) sound.play('check');
          else if (m.captured) sound.play('capture');
          else sound.play('place');
        } else {
          setGameState(passJanggiTurn(st).state);
        }
      } else if (gameId === 'baduk') {
        const st = gameState as BadukState;
        const m = move as BadukCoord | 'pass';
        if (m === 'pass') {
          setGameState(passBadukTurn(st).state);
          onToast('info', 'AI(백)가 차례를 넘겼습니다(PASS).');
          sound.play('click');
        } else {
          const res = applyBadukMove(st, m.row, m.col);
          setGameState(res.state);
          if ((res.capturedCount ?? 0) > 0) sound.play('capture');
          else sound.play('place');
        }
      }
    };

    let timer = 0;
    request.promise
      .then((move) => {
        if (cancelled) return;
        // keep a brief, natural "thinking" beat even when the engine answers instantly
        const wait = Math.max(0, 280 - (Date.now() - startedAt));
        timer = window.setTimeout(() => {
          if (cancelled) return;
          applyAIMove(move);
          setAiThinking(false);
        }, wait);
      })
      .catch(() => {
        if (cancelled) return;
        setAiThinking(false);
        onToast('error', 'AI 연산 중 예외가 발생했습니다. 새 대국을 시작해 주세요.');
      });

    return () => {
      cancelled = true;
      request.cancel();
      window.clearTimeout(timer);
    };
  }, [aiTurnNow, gameId, gameState, onToast]);

  // --- Player Action Handlers ---

  const handleGomokuPlace = useCallback(
    (row: number, col: number) => {
      if (aiThinking || gameId !== 'gomoku') return;
      const res = applyGomokuMove(gameState as GomokuState, row, col);
      if (res.error) {
        sound.play('illegal');
        onToast('warning', res.error);
        return;
      }
      sound.play('place');
      setGameState(res.state);
    },
    [aiThinking, gameId, gameState, onToast]
  );

  const handleChessMove = useCallback(
    (from: ChessCoord, to: ChessCoord, promotion?: 'q' | 'r' | 'b' | 'n') => {
      if (aiThinking || gameId !== 'chess') return;
      const st = gameState as ChessState;
      const targetPiece = st.board[to.row][to.col];
      const res = applyChessMove(st, from, to, promotion);
      if (res.error) {
        sound.play('illegal');
        onToast('warning', res.error);
        return;
      }
      if (res.state.inCheck) sound.play('check');
      else if (targetPiece) sound.play('capture');
      else sound.play('place');
      setGameState(res.state);
    },
    [aiThinking, gameId, gameState, onToast]
  );

  const handleJanggiMove = useCallback(
    (from: JanggiCoord, to: JanggiCoord) => {
      if (aiThinking || gameId !== 'janggi') return;
      const st = gameState as JanggiState;
      const targetPiece = st.board[to.row][to.col];
      const res = applyJanggiMove(st, from, to);
      if (res.error) {
        sound.play('illegal');
        onToast('warning', res.error);
        return;
      }
      if (res.warning) onToast('warning', res.warning);
      if (res.state.inCheck) sound.play('check');
      else if (targetPiece) sound.play('capture');
      else sound.play('place');
      setGameState(res.state);
    },
    [aiThinking, gameId, gameState, onToast]
  );

  const handleBadukPlace = useCallback(
    (row: number, col: number) => {
      if (aiThinking || gameId !== 'baduk') return;
      const res = applyBadukMove(gameState as BadukState, row, col);
      if (res.error) {
        sound.play('illegal');
        onToast('warning', res.error);
        return;
      }
      if ((res.capturedCount ?? 0) > 0) {
        sound.play('capture');
        onToast('success', `백돌 ${res.capturedCount}점을 따냈습니다!`);
      } else {
        sound.play('place');
      }
      setGameState(res.state);
    },
    [aiThinking, gameId, gameState, onToast]
  );

  const handleUndo = () => {
    if (aiThinking || gameState.history.length === 0) return;
    sound.play('click');
    recordedRef.current = false;
    setReviewPly(null);
    if (gameId === 'gomoku') setGameState(undoGomokuMove(gameState as GomokuState));
    else if (gameId === 'chess') setGameState(undoChessMove(gameState as ChessState));
    else if (gameId === 'janggi') setGameState(undoJanggiMove(gameState as JanggiState));
    else if (gameId === 'baduk') setGameState(undoBadukMove(gameState as BadukState));
  };

  const handleRestart = (overrideSettings?: Partial<AppSettings>) => {
    sound.play('click');
    recordedRef.current = false;
    setAiThinking(false);
    setReviewPly(null);
    setHintsUsed(0);
    hintReqRef.current?.cancel();
    hintReqRef.current = null;
    setHintBusy(false);
    setHint(null);
    const merged: AppSettings = { ...settings, ...overrideSettings };
    const fresh = createFreshState(gameId, merged);
    setGameState(fresh);
    onSaveSession(gameId, null);
  };

  const handlePass = () => {
    if (aiThinking || gameState.status !== 'playing') return;
    if (gameId === 'janggi') {
      const res = passJanggiTurn(gameState as JanggiState);
      if (res.error) {
        sound.play('illegal');
        onToast('warning', res.error);
        return;
      }
      sound.play('click');
      setGameState(res.state);
    } else if (gameId === 'baduk') {
      const res = passBadukTurn(gameState as BadukState);
      if (res.error) {
        onToast('warning', res.error);
        return;
      }
      sound.play('click');
      setGameState(res.state);
    }
  };

  const handleResign = () => {
    if (aiThinking || gameState.status !== 'playing') return;
    sound.play('click');
    if (gameId === 'baduk') {
      setGameState(resignBadukGame(gameState as BadukState));
    } else {
      // the other engines have no resign helper; ending the game is just a status change
      setGameState({ ...gameState, status: 'loss', endReason: '기권으로 대국을 마쳤습니다.' } as AnyGameState);
    }
  };

  const handleCopyMoveLog = async () => {
    const meta = GAME_CATALOG[gameId];
    const lines = [
      `[BOARD MASTERS - ${meta.name} (AI ${LEVELS[gameId].label(gameState.rank)})]`,
      ...gameState.moveLog.map(
        (m: MoveLogItem) =>
          `${m.turn}. ${m.actor === 'player' ? '나' : 'AI'} ${m.notation}${
            m.detail ? ` (${m.detail})` : ''
          }`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedLog(true);
      onToast('success', '기보를 클립보드에 복사했습니다.');
      window.setTimeout(() => setCopiedLog(false), 1800);
    } catch {
      onToast('error', '클립보드 복사에 실패했습니다.');
    }
  };

  const meta = GAME_CATALOG[gameId];
  const inCheckAlert =
    (gameId === 'chess' && (gameState as ChessState).inCheck) ||
    (gameId === 'janggi' && (gameState as JanggiState).inCheck);

  const janggiScores =
    gameId === 'janggi' ? calculateJanggiScores((gameState as JanggiState).board) : null;
  const badukLive =
    gameId === 'baduk'
      ? (gameState as BadukState).finalScore ??
        scoreBadukBoard((gameState as BadukState).board, (gameState as BadukState).komi)
      : null;

  const endBannerText =
    gameState.status === 'win'
      ? '승리했습니다!'
      : gameState.status === 'loss'
        ? 'AI가 승리했습니다'
        : '무승부로 종료되었습니다';

  const endReason =
    'endReason' in gameState && gameState.endReason
      ? gameState.endReason
      : gameState.status === 'win'
        ? '5목을 먼저 완성했습니다!'
        : gameState.status === 'loss'
          ? 'AI가 5목을 완성했습니다.'
          : '모든 교차점이 채워졌습니다.';

  // ---------------------------------------------------------------- UI state
  const [resultDismissed, setResultDismissed] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // 2D is the default; 3D only when the player picked it. Only an explicit pick is stored
  // (the old 'bm-chess-view' key was written automatically, so it is ignored and cleared).
  const [chessView, setChessViewState] = useState<'3d' | '2d'>(() => {
    try {
      window.localStorage.removeItem('bm-chess-view');
      return window.localStorage.getItem('bm-chess-view-choice') === '3d' ? '3d' : '2d';
    } catch {
      return '2d';
    }
  });
  const setChessView = (v: '3d' | '2d') => {
    setChessViewState(v);
    try {
      window.localStorage.setItem('bm-chess-view-choice', v);
    } catch {
      /* storage unavailable: keep the choice for this session only */
    }
  };
  const [confirm, setConfirm] = useState<null | {
    title: string;
    body: string;
    label: string;
    tone?: 'default' | 'danger';
    action: () => void;
  }>(null);

  const isOver = gameState.status !== 'playing';
  useEffect(() => {
    if (!isOver) setResultDismissed(false);
  }, [isOver]);

  const inProgress = !isOver && gameState.moveLog.length > 0;
  const guardRestart = (action: () => void) => {
    if (!inProgress) {
      action();
      return;
    }
    setConfirm({
      title: '새 대국을 시작할까요?',
      body: '진행 중인 대국은 저장되지 않고 사라집니다. 전적에는 기록되지 않습니다.',
      label: '새 대국 시작',
      action,
    });
  };

  const levelLabel = LEVELS[gameId].label(gameState.rank ?? settings.rankByGame[gameId]);

  // ---------------------------------------------------------------- players
  const playerTurn = !isOver && !aiTurnNow;
  const checkLabel = gameId === 'janggi' ? '장군' : '체크';
  const playerAlert = inCheckAlert && playerTurn ? checkLabel : null;
  const aiAlert = inCheckAlert && !isOver && aiTurnNow ? checkLabel : null;

  // ---------------------------------------------------------------- 복기 (review)
  const totalPly = gameState.moveLog.length;
  const reviewing = reviewPly !== null;
  const shownPly = reviewPly ?? totalPly;
  const viewState: AnyGameState = reviewing ? positionAt(gameId, gameState, reviewPly) : gameState;
  const goToPly = (p: number) => {
    const next = Math.max(0, Math.min(totalPly, p));
    // stepping onto the live position mid-game simply returns to play
    setReviewPly(!isOver && next >= totalPly ? null : next);
  };
  useEffect(() => {
    if (reviewPly === null) return;
    logContainerRef.current
      ?.querySelector<HTMLElement>(`[data-ply="${reviewPly}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [reviewPly]);

  // ---------------------------------------------------------------- 힌트 (hint)
  const canHint = playerTurn && !aiThinking && !reviewing;
  const cancelHint = () => {
    hintReqRef.current?.cancel();
    hintReqRef.current = null;
    setHintBusy(false);
  };
  const handleHint = () => {
    if (hintBusy) {
      cancelHint();
      return;
    }
    if (hint) {
      setHint(null);
      return;
    }
    if (!canHint) return;
    sound.play('click');
    const askedAt = gameState;
    const req = requestAIMove(gameId, hintRequestState(gameId, askedAt));
    hintReqRef.current = req;
    setHintBusy(true);
    req.promise
      .then((move) => {
        if (hintReqRef.current !== req) return;
        hintReqRef.current = null;
        setHintBusy(false);
        const h = hintFromAIMove(gameId, move);
        if (!h || !hintIsLegal(gameId, askedAt, h)) {
          onToast('info', '지금은 추천할 만한 수를 찾지 못했습니다.');
          return;
        }
        setHint(h);
        setHintsUsed((n) => n + 1);
        if (h.kind === 'pass') onToast('info', `힌트: ${describeHint(gameId, askedAt, h)}.`);
      })
      .catch(() => {
        if (hintReqRef.current !== req) return;
        hintReqRef.current = null;
        setHintBusy(false);
        onToast('error', '힌트를 계산하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      });
  };

  // ---------------------------------------------------------------- keyboard
  const dialogOpen = rulesOpen || confirm !== null || (isOver && !resultDismissed);
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e: KeyboardEvent) => {
    if (dialogOpen || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (t?.getAttribute('role') === 'slider') return;
    switch (e.key) {
      case 'ArrowLeft':
        if (totalPly === 0) return;
        e.preventDefault();
        goToPly(shownPly - 1);
        break;
      case 'ArrowRight':
        if (!reviewing) return;
        e.preventDefault();
        goToPly(shownPly + 1);
        break;
      case 'Home':
        if (totalPly === 0) return;
        e.preventDefault();
        goToPly(0);
        break;
      case 'End':
        if (!reviewing) return;
        e.preventDefault();
        goToPly(totalPly);
        break;
      case 'Escape':
        if (hintBusy) cancelHint();
        else if (hint) setHint(null);
        else if (reviewing) setReviewPly(null);
        break;
      case 'h':
      case 'H':
      case 'ㅗ':
        e.preventDefault();
        handleHint();
        break;
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const avatar = (who: 'player' | 'ai') => {
    const mine = who === 'player';
    switch (gameId) {
      case 'gomoku':
      case 'baduk':
        return <StoneSvg color={mine ? 'b' : 'w'} className="w-full h-full" />;
      case 'chess':
        return <ChessPieceSvg piece={{ color: mine ? 'w' : 'b', type: 'k' }} className="w-full h-full" />;
      case 'janggi':
        return <JanggiPieceSvg label={mine ? '楚' : '漢'} side={mine ? 'cho' : 'han'} className="w-full h-full" />;
    }
  };

  const plateExtras = (who: 'player' | 'ai'): React.ReactNode => {
    const mine = who === 'player';
    if (gameId === 'chess') {
      const st = gameState as ChessState;
      const taken = [...(mine ? st.capturedByWhite : st.capturedByBlack)].sort(
        (a, b) => CHESS_VALUE[b] - CHESS_VALUE[a]
      );
      const diff =
        st.capturedByWhite.reduce((s, t) => s + CHESS_VALUE[t], 0) -
        st.capturedByBlack.reduce((s, t) => s + CHESS_VALUE[t], 0);
      const lead = mine ? diff : -diff;
      return (
        <>
          <span className="flex items-center">
            {taken.map((t, i) => (
              <span key={i} className="w-5 h-5 -ml-1.5 first:ml-0 flex items-center justify-center">
                <ChessPieceSvg piece={{ color: mine ? 'b' : 'w', type: t }} className="w-full h-full" />
              </span>
            ))}
          </span>
          {lead > 0 && <span className="font-mono-tech font-semibold text-slate-200">+{lead}</span>}
        </>
      );
    }
    if (gameId === 'janggi' && janggiScores) {
      const st = gameState as JanggiState;
      const taken = mine ? st.capturedByCho : st.capturedByHan;
      const takenSide = mine ? 'han' : 'cho';
      return (
        <>
          <span className="hidden sm:flex items-center">
            {taken.map((t, i) => (
              <span key={i} className="w-5 h-5 -ml-1 first:ml-0">
                <JanggiPieceSvg label={JANGGI_PIECE_LABEL[takenSide][t].hanja} side={takenSide} />
              </span>
            ))}
          </span>
          <span className="font-mono-tech font-semibold text-slate-200 tabular-nums">
            {mine ? janggiScores.cho : janggiScores.han}점
          </span>
        </>
      );
    }
    if (gameId === 'baduk' && badukLive) {
      const st = gameState as BadukState;
      return (
        <>
          <span>사석 {mine ? st.capturesByBlack : st.capturesByWhite}</span>
          <span className="font-mono-tech font-semibold text-slate-200 tabular-nums">
            {mine ? badukLive.blackTotal : badukLive.whiteTotal}집
          </span>
        </>
      );
    }
    return null;
  };

  const scoreFact = (() => {
    if (gameId === 'janggi' && janggiScores) return { label: '초 : 한', value: `${janggiScores.cho} : ${janggiScores.han}` };
    if (gameId === 'baduk' && badukLive) return { label: '흑 : 백', value: `${badukLive.blackTotal} : ${badukLive.whiteTotal}` };
    if (gameId === 'chess') {
      const st = gameState as ChessState;
      return { label: '잡은 기물', value: `${st.capturedByWhite.length} : ${st.capturedByBlack.length}` };
    }
    return { label: '판', value: '15×15' };
  })();

  const tools: {
    key: string;
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    disabled?: boolean;
    danger?: boolean;
    title?: string;
    accent?: boolean;
  }[] = [
    {
      key: 'undo',
      label: '무르기',
      icon: <IconUndo className="w-[18px] h-[18px]" />,
      onClick: handleUndo,
      disabled: aiThinking || gameState.history.length === 0,
    },
    {
      key: 'hint',
      label: hintBusy ? '취소' : hint ? '힌트 끄기' : '힌트',
      icon: hintBusy ? (
        <span className="w-[18px] h-[18px] rounded-full border-2 border-emerald-300/25 border-t-emerald-300 animate-spin" />
      ) : (
        <IconBulb className="w-[18px] h-[18px]" />
      ),
      onClick: handleHint,
      disabled: !hintBusy && !hint && !canHint,
      title: hintBusy ? '힌트 계산 취소 (Esc)' : hint ? '힌트 표시 끄기 (Esc)' : '가장 좋은 수 보기 (H)',
      accent: hintBusy || hint !== null,
    },
    {
      key: 'new',
      label: '새 대국',
      icon: <IconRefresh className="w-[18px] h-[18px]" />,
      onClick: () => guardRestart(() => handleRestart()),
    },
  ];
  if (gameId === 'janggi' || gameId === 'baduk') {
    tools.push({
      key: 'pass',
      label: gameId === 'janggi' ? '한수쉼' : '패스',
      icon: <IconPass className="w-[18px] h-[18px]" />,
      onClick: handlePass,
      disabled: aiThinking || isOver,
    });
  }
  tools.push({
    key: 'resign',
    label: '기권',
    icon: <IconFlag className="w-[18px] h-[18px]" />,
    danger: true,
    disabled: aiThinking || isOver || totalPly === 0,
    onClick: () =>
      setConfirm({
        title: '기권할까요?',
        body: '이 대국은 패배로 기록됩니다.',
        label: '기권하기',
        tone: 'danger',
        action: handleResign,
      }),
  });

  const boardLocked = aiThinking || reviewing;
  const shownHint = reviewing ? null : hint;

  // Board is sized from the viewport height so the whole table fits on screen.
  const boardAspect = gameId === 'janggi' ? 0.9 : 1;
  const boardColumnWidth = `min(100%, max(320px, calc((100svh - 250px) * ${boardAspect})))`;

  return (
    <main className="relative overflow-x-clip max-w-[1240px] mx-auto px-4 sm:px-8 pt-5 sm:pt-7 pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 lg:gap-10 items-start">
        {/* ------------------------------------------------ Table */}
        <section className="relative mx-auto w-full" style={{ maxWidth: boardColumnWidth }}>
          {/* lamp light pooled on the table */}
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-x-6 sm:-inset-x-24 top-10 bottom-10 -z-10 bg-[radial-gradient(closest-side,rgba(214,168,96,0.13),transparent)] blur-2xl"
          />

          <PlayerPlate
            avatar={avatar('ai')}
            name={`AI · ${levelLabel}`}
            sub={meta.aiLabel}
            active={!isOver && aiTurnNow}
            thinking={aiThinking}
            alert={aiAlert}
          >
            {plateExtras('ai')}
          </PlayerPlate>

          <div className="relative my-2.5">
            {gameId === 'gomoku' && (
              <GomokuBoard
                state={viewState as GomokuState}
                hint={shownHint}
                disabled={boardLocked}
                showCoordinates={settings.showCoordinates}
                onPlace={handleGomokuPlace}
              />
            )}
            {gameId === 'chess' &&
              (chessView === '3d' ? (
                <Suspense
                  fallback={
                    <div className="aspect-square w-full flex items-center justify-center text-xs text-slate-500">
                      3D 체스판을 준비하는 중…
                    </div>
                  }
                >
                  <ChessBoard3D
                    state={viewState as ChessState}
                    hint={shownHint}
                    disabled={boardLocked}
                    showCoordinates={settings.showCoordinates}
                    onMove={handleChessMove}
                  />
                </Suspense>
              ) : (
                <ChessBoard
                  state={viewState as ChessState}
                  hint={shownHint}
                  disabled={boardLocked}
                  showCoordinates={settings.showCoordinates}
                  onMove={handleChessMove}
                />
              ))}
            {gameId === 'janggi' && (
              <JanggiBoard
                state={viewState as JanggiState}
                hint={shownHint}
                disabled={boardLocked}
                showCoordinates={settings.showCoordinates}
                onMove={handleJanggiMove}
              />
            )}
            {gameId === 'baduk' && (
              <BadukBoard
                state={viewState as BadukState}
                hint={shownHint}
                disabled={boardLocked}
                showCoordinates={settings.showCoordinates}
                onPlace={handleBadukPlace}
              />
            )}

            {reviewing && (
              <div className="absolute left-1/2 -translate-x-1/2 bottom-4 z-40 animate-fade-up flex items-center gap-1 pl-3.5 pr-1.5 py-1.5 rounded-full bg-[#141311]/90 backdrop-blur border border-cyan-300/20 shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)] whitespace-nowrap">
                <span className="text-[12px] font-semibold text-cyan-200 mr-1">복기 중</span>
                <button
                  type="button"
                  onClick={() => goToPly(shownPly - 1)}
                  disabled={shownPly === 0}
                  aria-label="이전 수"
                  className="w-7 h-7 flex items-center justify-center rounded-full text-slate-300 hover:text-slate-50 hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <IconStepBack className="w-4 h-4" />
                </button>
                <span className="min-w-[56px] text-center font-mono-tech text-[12px] tabular-nums text-slate-100">
                  {shownPly}
                  <span className="text-slate-500"> / {totalPly}</span>
                </span>
                <button
                  type="button"
                  onClick={() => goToPly(shownPly + 1)}
                  disabled={shownPly >= totalPly}
                  aria-label="다음 수"
                  className="w-7 h-7 flex items-center justify-center rounded-full text-slate-300 hover:text-slate-50 hover:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                >
                  <IconStepForward className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setReviewPly(null)}
                  className="ml-1 px-3.5 py-1 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  {isOver ? '복기 마치기' : '현재 국면으로'}
                </button>
              </div>
            )}

            {isOver && resultDismissed && !reviewing && (
              <div className="absolute left-1/2 -translate-x-1/2 bottom-4 z-20 animate-fade-up flex items-center gap-3 pl-4 pr-1.5 py-1.5 rounded-full bg-[#141311]/90 backdrop-blur border border-white/[0.1] shadow-[0_12px_30px_-10px_rgba(0,0,0,0.8)] whitespace-nowrap">
                <span className="text-[13px] font-semibold text-slate-100">{endBannerText}</span>
                <button
                  type="button"
                  onClick={() => setResultDismissed(false)}
                  className="px-3 py-1 rounded-full text-xs text-slate-300 hover:bg-white/[0.08] cursor-pointer"
                >
                  결과
                </button>
                {totalPly > 0 && (
                  <button
                    type="button"
                    onClick={() => goToPly(0)}
                    className="px-3 py-1 rounded-full text-xs text-slate-300 hover:bg-white/[0.08] cursor-pointer"
                  >
                    복기
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRestart()}
                  className="px-3.5 py-1 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  다시 대국
                </button>
              </div>
            )}
          </div>

          <PlayerPlate
            avatar={avatar('player')}
            name="나"
            sub={meta.playerLabel}
            active={playerTurn}
            thinking={hintBusy}
            alert={playerAlert}
            note={
              hintBusy
                ? { tone: 'hint', text: '최선의 수를 찾는 중…' }
                : shownHint
                  ? { tone: 'hint', text: `힌트 · ${describeHint(gameId, gameState, shownHint)}` }
                  : null
            }
          >
            {plateExtras('player')}
          </PlayerPlate>
        </section>

        {/* ------------------------------------------------ Panel */}
        <aside className="glass-panel rounded-[24px] flex flex-col overflow-hidden lg:sticky lg:top-[88px] lg:h-[calc(100svh-120px)] lg:max-h-[880px] lg:min-h-[560px]">
          {/* Title */}
          <div className="px-6 pt-6 pb-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] text-slate-500">
                <button
                  type="button"
                  onClick={onExit}
                  className="hover:text-slate-200 transition-colors cursor-pointer"
                >
                  로비
                </button>
                <span className="text-slate-600" aria-hidden>/</span>
                <span className="tracking-[0.16em]">{meta.englishName}</span>
              </div>
              <h1 className="font-display text-[28px] leading-tight font-bold text-slate-50 mt-1.5">{meta.name}</h1>
            </div>
            <span
              className={`mt-1 shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                isOver
                  ? 'bg-white/[0.05] text-slate-400'
                  : aiThinking
                    ? 'bg-cyan-400/10 text-cyan-200'
                    : 'bg-emerald-400/10 text-emerald-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOver ? 'bg-slate-500' : aiThinking ? 'bg-cyan-400 animate-pulse' : 'bg-emerald-400'
                }`}
              />
              {isOver ? '대국 종료' : aiThinking ? 'AI 차례' : '내 차례'}
            </span>
          </div>

          {/* Settings */}
          <div className="px-6 pb-5 space-y-3.5">
            <RankPicker
              spec={LEVELS[gameId]}
              value={settings.rankByGame[gameId]}
              onChange={(r) => onChangeRank(gameId, r)}
            />

            {gameId === 'chess' && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400">보기</span>
                <div className="flex gap-1 p-1 rounded-full bg-black/25 border border-white/[0.05]" role="radiogroup" aria-label="체스판 보기">
                  {(['2d', '3d'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={chessView === v}
                      onClick={() => setChessView(v)}
                      className={`px-3.5 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        chessView === v ? 'bg-slate-100 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {v.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {gameId === 'janggi' && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-400 shrink-0">초(楚) 차림</span>
                <select
                  value={settings.janggiFormation}
                  onChange={(e) => {
                    const nextF = e.target.value as JanggiFormation;
                    guardRestart(() => {
                      onChangeJanggiFormation(nextF);
                      handleRestart({ janggiFormation: nextF });
                    });
                  }}
                  className="bg-black/25 border border-white/[0.07] rounded-full px-3.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-400/50 cursor-pointer"
                >
                  {(Object.keys(JANGGI_FORMATION_LABELS) as JanggiFormation[]).map((f) => (
                    <option key={f} value={f} className="bg-slate-900">
                      {JANGGI_FORMATION_LABELS[f]}
                    </option>
                  ))}
                </select>
              </div>
            )}

          </div>

          {/* Move log */}
          <div className="flex-1 min-h-[220px] flex flex-col border-t border-white/[0.06] px-6 pt-4">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-semibold text-slate-300">
                기보 <span className="text-slate-500 font-normal ml-1">{gameState.moveLog.length}수</span>
                {hintsUsed > 0 && (
                  <span className="text-slate-500 font-normal" title="이번 대국에서 사용한 힌트">
                    {' '}· 힌트 {hintsUsed}
                  </span>
                )}
              </span>
              <button
                type="button"
                disabled={gameState.moveLog.length === 0}
                onClick={handleCopyMoveLog}
                className="flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-cyan-300 disabled:opacity-40 transition-colors cursor-pointer"
              >
                {copiedLog ? <IconCheck className="w-3.5 h-3.5 text-emerald-400" /> : <IconCopy className="w-3.5 h-3.5" />}
                {copiedLog ? '복사됨' : '복사'}
              </button>
            </div>
            <MoveTable
              ref={logContainerRef}
              moves={gameState.moveLog}
              activePly={reviewPly}
              onSelect={goToPly}
            />
            {totalPly > 0 && (
              <div className="-mx-2 border-t border-white/[0.05]">
                <ReviewBar ply={shownPly} total={totalPly} reviewing={reviewing} onGo={goToPly} />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="border-t border-white/[0.06] bg-black/15 px-4 py-3">
            <div className="flex items-stretch gap-1">
              {tools.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={t.onClick}
                  disabled={t.disabled}
                  title={t.title ?? t.label}
                  aria-pressed={t.accent || undefined}
                  className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${
                    t.danger
                      ? 'text-rose-300/90 hover:bg-rose-500/10'
                      : t.accent
                        ? 'text-emerald-200 bg-emerald-400/10 hover:bg-emerald-400/15'
                        : 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]'
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium text-slate-300 hover:text-slate-50 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <span className="w-[18px] h-[18px] rounded-full border-[1.6px] border-current flex items-center justify-center text-[11px] font-bold leading-none">
                  ?
                </span>
                규칙
              </button>
            </div>
          </div>
        </aside>
      </div>

      <ResultDialog
        open={isOver && !resultDismissed}
        outcome={gameState.status === 'playing' ? 'draw' : gameState.status}
        title={endBannerText}
        reason={endReason}
        emblem={avatar(gameState.status === 'loss' ? 'ai' : 'player')}
        facts={[
          { label: '총 수', value: `${gameState.moveLog.length}` },
          { label: LEVELS[gameId].unit, value: levelLabel },
          scoreFact,
        ]}
        note={hintsUsed > 0 ? `힌트 ${hintsUsed}회 사용` : '힌트 없이 둔 대국'}
        copied={copiedLog}
        onRematch={() => handleRestart()}
        onCopy={handleCopyMoveLog}
        onClose={() => setResultDismissed(true)}
        onReview={() => {
          setResultDismissed(true);
          if (totalPly > 0) setReviewPly(0);
        }}
        onExit={onExit}
      />

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ''}
        body={confirm?.body ?? ''}
        confirmLabel={confirm?.label ?? ''}
        tone={confirm?.tone}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const act = confirm?.action;
          setConfirm(null);
          act?.();
        }}
      />

      <Dialog open={rulesOpen} onClose={() => setRulesOpen(false)} label={`${meta.name} 규칙`}>
        <div className="p-6 space-y-3">
          <div className="text-[11px] tracking-[0.16em] text-slate-500">{meta.englishName}</div>
          <h2 className="font-display text-xl font-bold text-slate-50">{meta.name} 규칙</h2>
          <p className="text-sm text-slate-400 leading-relaxed">{RULES[gameId]}</p>
        </div>
        <div className="px-6 pb-6 flex justify-end">
          <button
            type="button"
            data-autofocus
            onClick={() => setRulesOpen(false)}
            className="px-5 py-2 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer"
          >
            확인
          </button>
        </div>
      </Dialog>
    </main>
  );
};
