import React from 'react';
import { GOMOKU_SIZE, GomokuState } from '../../engines/gomoku';
import { StoneSvg } from '../pieces/Pieces';
import type { Hint } from '../game/hint';
import { HintStone } from './HintMarks';

interface GomokuBoardProps {
  state: GomokuState;
  disabled: boolean;
  showCoordinates: boolean;
  onPlace: (row: number, col: number) => void;
  /** Suggested point to mark (힌트). */
  hint?: Hint | null;
}

const COLS = 'ABCDEFGHIJKLMNO';
const STAR_POINTS = [
  [3, 3],
  [3, 11],
  [7, 7],
  [11, 3],
  [11, 11],
];

export const GomokuBoard: React.FC<GomokuBoardProps> = ({
  state,
  disabled,
  showCoordinates,
  onPlace,
  hint,
}) => {
  const hintAt = hint?.kind === 'point' ? hint.at : null;
  const winSet = new Set(state.winningLine.map((c) => `${c.row},${c.col}`));
  const cellPct = 100 / GOMOKU_SIZE;
  const half = cellPct / 2;

  return (
    <div className="w-full mx-auto select-none">
      <div className="relative rounded-[22px] p-3 sm:p-5 wood-frame">
        {/* Top coordinate labels */}
        {showCoordinates && (
          <div className="grid grid-cols-15 mb-1 pl-5 sm:pl-6">
            {Array.from({ length: GOMOKU_SIZE }, (_, c) => (
              <div
                key={c}
                className="text-center font-mono-tech text-[9px] sm:text-[10px] text-slate-500"
              >
                {COLS[c]}
              </div>
            ))}
          </div>
        )}

        <div className="flex">
          {/* Left coordinate labels */}
          {showCoordinates && (
            <div className="flex flex-col justify-around pr-1.5 sm:pr-2 w-5 sm:w-6">
              {Array.from({ length: GOMOKU_SIZE }, (_, r) => (
                <div
                  key={r}
                  className="text-right font-mono-tech text-[9px] sm:text-[10px] text-slate-500 leading-none"
                >
                  {GOMOKU_SIZE - r}
                </div>
              ))}
            </div>
          )}

          {/* Board intersection canvas */}
          <div className="relative flex-1 aspect-square rounded-md wood-kaya overflow-hidden">
            {/* SVG Grid Lines & Star Points */}
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full pointer-events-none"
              preserveAspectRatio="none"
            >
              {Array.from({ length: GOMOKU_SIZE }, (_, i) => {
                const pos = half + i * cellPct;
                return (
                  <g key={i}>
                    <line
                      x1={half}
                      y1={pos}
                      x2={100 - half}
                      y2={pos}
                      stroke="rgba(60, 35, 10, 0.62)"
                      strokeWidth="0.18"
                    />
                    <line
                      x1={pos}
                      y1={half}
                      x2={pos}
                      y2={100 - half}
                      stroke="rgba(60, 35, 10, 0.62)"
                      strokeWidth="0.18"
                    />
                  </g>
                );
              })}

              {STAR_POINTS.map(([r, c]) => (
                <circle
                  key={`${r}-${c}`}
                  cx={half + c * cellPct}
                  cy={half + r * cellPct}
                  r="0.58"
                  fill="rgba(50, 28, 8, 0.85)"
                />
              ))}
            </svg>

            {/* Interactive intersections */}
            <div className="relative grid grid-cols-15 grid-rows-15 w-full h-full">
              {state.board.map((rowArr, r) =>
                rowArr.map((cell, c) => {
                  const isLast = state.lastMove?.row === r && state.lastMove?.col === c;
                  const isWin = winSet.has(`${r},${c}`);
                  const canClick = !disabled && state.status === 'playing' && cell === 0;

                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      disabled={!canClick}
                      onClick={() => onPlace(r, c)}
                      aria-label={`${COLS[c]}${GOMOKU_SIZE - r}`}
                      className={`group relative flex items-center justify-center focus:outline-none ${
                        canClick ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {/* Hover ghost stone */}
                      {canClick && (
                        <span className="w-[78%] h-[78%] rounded-full bg-[#141311]/35 opacity-0 group-hover:opacity-100 transition-opacity duration-150" />
                      )}

                      {hintAt?.row === r && hintAt.col === c && cell === 0 && <HintStone color="b" />}

                      {/* Placed stone */}
                      {cell !== 0 && (
                        <span
                          className={`animate-stone-drop relative w-[98%] h-[98%] rounded-full transition-transform ${
                            isWin
                              ? 'ring-2 ring-[#b8312f] ring-offset-1 ring-offset-transparent'
                              : ''
                          }`}
                        >
                          <StoneSvg color={cell === 1 ? 'b' : 'w'} className="absolute inset-0 w-full h-full" />
                          {isLast && !isWin && (
                            <span
                              className={`absolute inset-[37%] rounded-full shadow-[0_0_0_1px_rgba(0,0,0,0.15)] ${
                                cell === 1
                                  ? 'bg-[#e0483f]'
                                  : 'bg-[#c23a32]'
                              }`}
                            />
                          )}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
