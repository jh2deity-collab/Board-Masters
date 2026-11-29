import React, { useEffect, useMemo, useState } from 'react';
import {
  JANGGI_COLS,
  JANGGI_PIECE_LABEL,
  JANGGI_ROWS,
  JanggiCoord,
  JanggiPiece,
  JanggiState,
  findJanggiKing,
  getLegalJanggiMovesForSquare,
} from '../../engines/janggi';

interface JanggiBoardProps {
  state: JanggiState;
  disabled: boolean;
  showCoordinates: boolean;
  onMove: (from: JanggiCoord, to: JanggiCoord) => void;
  /** Suggested move to draw as an arrow (힌트). */
  hint?: Hint | null;
}

import { JanggiPieceSvg } from '../pieces/Pieces';
import type { Hint } from '../game/hint';
import { HintArrow } from './HintMarks';

const PIECE_SCALE: Record<JanggiPiece['type'], string> = {
  king: 'w-[92%] h-[92%] text-base sm:text-xl',
  chariot: 'w-[84%] h-[84%] text-sm sm:text-lg',
  cannon: 'w-[84%] h-[84%] text-sm sm:text-lg',
  horse: 'w-[82%] h-[82%] text-sm sm:text-base',
  elephant: 'w-[82%] h-[82%] text-sm sm:text-base',
  guard: 'w-[74%] h-[74%] text-xs sm:text-sm',
  soldier: 'w-[74%] h-[74%] text-xs sm:text-sm',
};


export const JanggiBoard: React.FC<JanggiBoardProps> = ({
  state,
  disabled,
  showCoordinates,
  onMove,
  hint,
}) => {
  const [selected, setSelected] = useState<JanggiCoord | null>(null);

  useEffect(() => {
    setSelected(null);
  }, [state.moveLog.length, state.status]);

  const legalMoves = useMemo(() => {
    if (!selected || disabled || state.status !== 'playing') return [];
    return getLegalJanggiMovesForSquare(state, selected.row, selected.col);
  }, [selected, state, disabled]);

  const legalTargets = useMemo(() => {
    const set = new Set<string>();
    for (const m of legalMoves) set.add(`${m.to.row},${m.to.col}`);
    return set;
  }, [legalMoves]);

  const checkedKing = useMemo(() => {
    if (!state.inCheck) return null;
    return findJanggiKing(state.board, state.turn);
  }, [state.board, state.inCheck, state.turn]);

  const handleClick = (r: number, c: number) => {
    if (disabled || state.status !== 'playing' || state.turn !== 'cho') return;

    if (selected && legalTargets.has(`${r},${c}`)) {
      onMove(selected, { row: r, col: c });
      setSelected(null);
      return;
    }

    const piece = state.board[r][c];
    if (piece && piece.side === 'cho') {
      if (selected && selected.row === r && selected.col === c) {
        setSelected(null);
      } else {
        setSelected({ row: r, col: c });
      }
    } else {
      setSelected(null);
    }
  };

  // SVG coordinate helpers (width 90, height 100 -> 10 units per intersection)
  const colX = (c: number) => 5 + c * 10;
  const rowY = (r: number) => 5 + r * 10;

  return (
    <div className="w-full mx-auto select-none">
      <div className="relative rounded-[22px] p-3 sm:p-5 wood-frame">
        {/* Top column indices */}
        {showCoordinates && (
          <div className="grid grid-cols-9 mb-1 pl-5">
            {Array.from({ length: JANGGI_COLS }, (_, c) => (
              <div key={c} className="text-center font-mono-tech text-[10px] text-slate-500">
                {c + 1}
              </div>
            ))}
          </div>
        )}

        <div className="flex">
          {showCoordinates && (
            <div className="flex flex-col justify-around pr-1.5 w-5">
              {Array.from({ length: JANGGI_ROWS }, (_, r) => (
                <div key={r} className="text-right font-mono-tech text-[10px] text-slate-500">
                  {r + 1}
                </div>
              ))}
            </div>
          )}

          {/* 9x10 Aspect Board */}
          <div className="relative flex-1 aspect-[9/10] rounded-md wood-kaya overflow-hidden">
            {/* SVG Authentic Janggi Grid + Both Palaces */}
            <svg
              viewBox="0 0 90 100"
              className="absolute inset-0 w-full h-full pointer-events-none"
              preserveAspectRatio="none"
            >
              {/* Outer border */}
              <rect
                x={colX(0)}
                y={rowY(0)}
                width={80}
                height={90}
                fill="none"
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.45"
              />

              {/* Horizontal lines */}
              {Array.from({ length: JANGGI_ROWS }, (_, r) => (
                <line
                  key={`h-${r}`}
                  x1={colX(0)}
                  y1={rowY(r)}
                  x2={colX(8)}
                  y2={rowY(r)}
                  stroke="rgba(60, 35, 10, 0.6)"
                  strokeWidth="0.28"
                />
              ))}

              {/* Vertical lines */}
              {Array.from({ length: JANGGI_COLS }, (_, c) => (
                <line
                  key={`v-${c}`}
                  x1={colX(c)}
                  y1={rowY(0)}
                  x2={colX(c)}
                  y2={rowY(9)}
                  stroke="rgba(60, 35, 10, 0.6)"
                  strokeWidth="0.28"
                />
              ))}

              {/* Han Palace (top rows 0..2, cols 3..5) subtle tint + diagonals */}
              <rect
                x={colX(3)}
                y={rowY(0)}
                width={20}
                height={20}
                fill="rgba(160, 40, 30, 0.05)"
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.35"
              />
              <line
                x1={colX(3)}
                y1={rowY(0)}
                x2={colX(5)}
                y2={rowY(2)}
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.3"
              />
              <line
                x1={colX(5)}
                y1={rowY(0)}
                x2={colX(3)}
                y2={rowY(2)}
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.3"
              />

              {/* Cho Palace (bottom rows 7..9, cols 3..5) subtle tint + diagonals */}
              <rect
                x={colX(3)}
                y={rowY(7)}
                width={20}
                height={20}
                fill="rgba(20, 90, 80, 0.05)"
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.35"
              />
              <line
                x1={colX(3)}
                y1={rowY(7)}
                x2={colX(5)}
                y2={rowY(9)}
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.3"
              />
              <line
                x1={colX(5)}
                y1={rowY(7)}
                x2={colX(3)}
                y2={rowY(9)}
                stroke="rgba(60, 35, 10, 0.7)"
                strokeWidth="0.3"
              />

              {/* Traditional cannon / soldier position markers */}
              {[
                [2, 1],
                [2, 7],
                [3, 0],
                [3, 2],
                [3, 4],
                [3, 6],
                [3, 8],
                [6, 0],
                [6, 2],
                [6, 4],
                [6, 6],
                [6, 8],
                [7, 1],
                [7, 7],
              ].map(([r, c]) => (
                <circle
                  key={`mk-${r}-${c}`}
                  cx={colX(c)}
                  cy={rowY(r)}
                  r="0.7"
                  fill="rgba(50, 28, 8, 0.7)"
                />
              ))}
            </svg>

            {/* Interactive 10x9 grid */}
            <div className="relative grid grid-cols-9 grid-rows-10 w-full h-full">
              {state.board.map((rowArr, r) =>
                rowArr.map((piece, c) => {
                  const isSelected = selected?.row === r && selected?.col === c;
                  const isTarget = legalTargets.has(`${r},${c}`);
                  const isLastFrom =
                    state.lastMove?.from.row === r && state.lastMove?.from.col === c;
                  const isLastTo = state.lastMove?.to.row === r && state.lastMove?.to.col === c;
                  const isCheckedKing = checkedKing?.row === r && checkedKing?.col === c;

                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onClick={() => handleClick(r, c)}
                      aria-label={`${r + 1}행 ${c + 1}열`}
                      className="relative flex items-center justify-center focus:outline-none cursor-pointer"
                    >
                      {/* Last move origin ring */}
                      {isLastFrom && !piece && (
                        <span className="w-3 h-3 rounded-full border border-[#3c230a]/50 bg-[#3c230a]/15" />
                      )}

                      {/* Legal empty target dot */}
                      {isTarget && !piece && (
                        <span className="w-3 h-3 rounded-full bg-[#2a1d10]/45 z-20" />
                      )}

                      {/* Piece */}
                      {piece && (
                        <div
                          className={`relative z-10 transition-transform duration-150 ${
                            PIECE_SCALE[piece.type]
                          } ${isSelected ? 'scale-110 -translate-y-0.5' : ''}`}
                        >
                          <JanggiPieceSvg
                            label={JANGGI_PIECE_LABEL[piece.side][piece.type].hanja}
                            side={piece.side}
                          />
                        </div>
                      )}

                      {/* Selection / Capture / Check / Last-move ring overlays */}
                      {isSelected && (
                        <span className="absolute inset-0.5 rounded-full border-2 border-[#f3e7c6] shadow-[0_0_0_2px_rgba(60,35,10,0.55)] pointer-events-none z-20" />
                      )}
                      {isTarget && piece && (
                        <span className="absolute inset-0.5 rounded-full border-2 border-[#2a1d10]/55 pointer-events-none z-20" />
                      )}
                      {isLastTo && !isSelected && !isTarget && (
                        <span className="absolute inset-1 rounded-full border-2 border-[#d9b54a]/80 pointer-events-none z-20" />
                      )}
                      {isCheckedKing && (
                        <span className="absolute inset-0 rounded-full border-2 border-[#c0392b] shadow-[0_0_12px_rgba(192,57,43,0.7)] pointer-events-none z-20 animate-pulse" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {hint?.kind === 'move' && (
              <HintArrow
                viewBox="0 0 90 100"
                unit={10}
                from={{ x: colX(hint.from.col), y: rowY(hint.from.row) }}
                to={{ x: colX(hint.to.col), y: rowY(hint.to.row) }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
