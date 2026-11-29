import React from 'react';
import { BadukState } from '../../engines/baduk';
import { StoneSvg } from '../pieces/Pieces';
import type { Hint } from '../game/hint';
import { HintStone } from './HintMarks';

interface BadukBoardProps {
  state: BadukState;
  disabled: boolean;
  showCoordinates: boolean;
  onPlace: (row: number, col: number) => void;
  /** Suggested point to mark (힌트). */
  hint?: Hint | null;
}

const COLS = 'ABCDEFGHJKLMNOPQRST';
const HOSHI = [3, 9, 15];

export const BadukBoard: React.FC<BadukBoardProps> = ({
  state,
  disabled,
  showCoordinates,
  onPlace,
  hint,
}) => {
  const hintAt = hint?.kind === 'point' ? hint.at : null;
  const size = state.size;
  const cellPct = 100 / size;
  const half = cellPct / 2;

  const starPoints: [number, number][] = HOSHI.flatMap((r) => HOSHI.map((c) => [r, c] as [number, number]));

  const territory = state.finalScore?.territoryMap ?? null;

  return (
    <div className="w-full mx-auto select-none">
      <div className="relative rounded-[22px] p-3 sm:p-5 wood-frame">
        {/* Top coordinate labels */}
        {showCoordinates && (
          <div
            className="grid mb-1 pl-5 sm:pl-6"
            style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: size }, (_, c) => (
              <div
                key={c}
                className="text-center font-mono-tech text-[8px] sm:text-[9px] text-slate-500"
              >
                {COLS[c]}
              </div>
            ))}
          </div>
        )}

        <div className="flex">
          {showCoordinates && (
            <div className="flex flex-col justify-around pr-1.5 sm:pr-2 w-5 sm:w-6">
              {Array.from({ length: size }, (_, r) => (
                <div
                  key={r}
                  className="text-right font-mono-tech text-[8px] sm:text-[9px] text-slate-500 leading-none"
                >
                  {size - r}
                </div>
              ))}
            </div>
          )}

          {/* Go Intersection Canvas */}
          <div className="relative flex-1 aspect-square rounded-md wood-kaya overflow-hidden">
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full pointer-events-none"
              preserveAspectRatio="none"
            >
              {Array.from({ length: size }, (_, i) => {
                const pos = half + i * cellPct;
                return (
                  <g key={i}>
                    <line
                      x1={half}
                      y1={pos}
                      x2={100 - half}
                      y2={pos}
                      stroke="rgba(60, 35, 10, 0.65)"
                      strokeWidth="0.16"
                    />
                    <line
                      x1={pos}
                      y1={half}
                      x2={pos}
                      y2={100 - half}
                      stroke="rgba(60, 35, 10, 0.65)"
                      strokeWidth="0.16"
                    />
                  </g>
                );
              })}

              {starPoints.map(([r, c]) => (
                <circle
                  key={`${r}-${c}`}
                  cx={half + c * cellPct}
                  cy={half + r * cellPct}
                  r="0.5"
                  fill="rgba(50, 28, 8, 0.85)"
                />
              ))}
            </svg>

            <div
              className="relative grid w-full h-full"
              style={{
                gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`,
              }}
            >
              {state.board.map((rowArr, r) =>
                rowArr.map((cell, c) => {
                  const isLast = state.lastMove?.row === r && state.lastMove?.col === c;
                  const canClick =
                    !disabled && state.status === 'playing' && state.turn === 1 && cell === 0;
                  const terrOwner = territory ? territory[r][c] : 0;

                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      disabled={!canClick}
                      onClick={() => onPlace(r, c)}
                      aria-label={`${COLS[c]}${size - r}`}
                      className={`group relative flex items-center justify-center focus:outline-none ${
                        canClick ? 'cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {/* Ghost stone on hover */}
                      {canClick && (
                        <span className="w-[74%] h-[74%] rounded-full bg-[#141311]/35 opacity-0 group-hover:opacity-100 transition-opacity" />
                      )}

                      {/* Territory overlay on empty intersection after scoring */}
                      {cell === 0 && terrOwner !== 0 && (
                        <span
                          className={`w-[34%] h-[34%] rounded-sm ${
                            terrOwner === 1
                              ? 'bg-[#1a1816]/85'
                              : 'bg-[#f6f3ec]/90 shadow-[0_0_0_1px_rgba(60,35,10,0.25)]'
                          }`}
                        />
                      )}

                      {hintAt?.row === r && hintAt.col === c && cell === 0 && (
                        <HintStone color="b" size="w-full h-full" />
                      )}

                      {/* Placed stone */}
                      {cell !== 0 && (
                        <span
                          className="animate-stone-drop relative w-[100%] h-[100%] rounded-full"
                        >
                          <StoneSvg color={cell === 1 ? 'b' : 'w'} className="absolute inset-0 w-full h-full" />
                          {isLast && (
                            <span
                              className={`absolute inset-[31%] rounded-full border-[1.5px] ${
                                cell === 1 ? 'border-[#f1ede5]' : 'border-[#1a1816]'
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
