import React from 'react';
import { ChessCoord, ChessState } from '../../engines/chess';
import { PromotionPiece, useChessInteraction } from './useChessInteraction';
import type { Hint } from '../game/hint';
import { HintArrow } from './HintMarks';

interface ChessBoardProps {
  state: ChessState;
  disabled: boolean;
  showCoordinates: boolean;
  onMove: (from: ChessCoord, to: ChessCoord, promotion?: 'q' | 'r' | 'b' | 'n') => void;
  /** Suggested move to draw as an arrow (힌트). */
  hint?: Hint | null;
}

import { ChessPieceSvg } from '../pieces/Pieces';

const FILES = 'abcdefgh';

export const ChessBoard: React.FC<ChessBoardProps> = ({
  state,
  disabled,
  showCoordinates,
  onMove,
  hint,
}) => {
  const {
    selected,
    legalTargetMap,
    checkedKing,
    pendingPromo,
    cancelPromo,
    handleSquareClick,
    handleChoosePromo,
  } = useChessInteraction(state, disabled, onMove);

  return (
    <div className="w-full mx-auto select-none">
      <div className="relative rounded-[20px] p-2 sm:p-3 wood-frame">
        <div className="relative aspect-square rounded-md overflow-hidden grid grid-cols-8 grid-rows-8 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.25)]">
          {state.board.map((rowArr, r) =>
            rowArr.map((piece, c) => {
              const isLight = (r + c) % 2 === 0;
              const isSelected = selected?.row === r && selected?.col === c;
              const isLast =
                (state.lastMove?.from.row === r && state.lastMove?.from.col === c) ||
                (state.lastMove?.to.row === r && state.lastMove?.to.col === c);
              const isLegalTarget = legalTargetMap.has(`${r},${c}`);
              const isCheckedKing = checkedKing?.row === r && checkedKing?.col === c;

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleSquareClick(r, c)}
                  aria-label={`${FILES[c]}${8 - r}`}
                  className={`relative flex items-center justify-center transition-colors focus:outline-none cursor-pointer ${
                    isLight ? 'bg-[#e9dbc0]' : 'bg-[#a87c52]'
                  } ${isLast ? 'after:absolute after:inset-0 after:bg-[#d9b54a]/35 after:pointer-events-none' : ''} ${
                    isSelected ? 'after:absolute after:inset-0 after:bg-[#d9b54a]/45 after:pointer-events-none' : ''
                  } ${
                    isCheckedKing
                      ? 'shadow-[inset_0_0_18px_6px_rgba(190,50,40,0.75)]'
                      : ''
                  }`}
                >
                  {/* Rank / File coordinates */}
                  {showCoordinates && c === 0 && (
                    <span className={`absolute top-0.5 left-1 font-mono-tech text-[9px] font-semibold pointer-events-none ${isLight ? 'text-[#6b4826]' : 'text-[#24160a]'}`}>
                      {8 - r}
                    </span>
                  )}
                  {showCoordinates && r === 7 && (
                    <span className={`absolute bottom-0.5 right-1 font-mono-tech text-[9px] font-semibold pointer-events-none ${isLight ? 'text-[#6b4826]' : 'text-[#24160a]'}`}>
                      {FILES[c]}
                    </span>
                  )}

                  {/* Legal target indicator */}
                  {isLegalTarget && !piece && (
                    <span className="w-[28%] h-[28%] rounded-full bg-[#2a1d10]/25 z-10 pointer-events-none" />
                  )}
                  {isLegalTarget && piece && (
                    <span className="absolute inset-[6%] rounded-full border-[5px] border-[#2a1d10]/25 z-10 pointer-events-none" />
                  )}

                  {piece && (
                    <div className="relative z-10 w-full h-full flex items-center justify-center">
                      <ChessPieceSvg piece={piece} />
                    </div>
                  )}
                </button>
              );
            })
          )}

          {hint?.kind === 'move' && (
            <HintArrow
              viewBox="0 0 8 8"
              unit={1}
              from={{ x: hint.from.col + 0.5, y: hint.from.row + 0.5 }}
              to={{ x: hint.to.col + 0.5, y: hint.to.row + 0.5 }}
            />
          )}

          {pendingPromo && <PromotionPicker onChoose={handleChoosePromo} onCancel={cancelPromo} />}
        </div>
      </div>
    </div>
  );
};

export const PromotionPicker: React.FC<{
  onChoose: (p: PromotionPiece) => void;
  onCancel: () => void;
}> = ({ onChoose, onCancel }) => (
  <div className="absolute inset-0 z-30 bg-[#141311]/75 backdrop-blur-sm flex items-center justify-center p-4">
    <div className="glass-panel rounded-2xl p-5 space-y-3 text-center animate-fade-up" role="dialog" aria-label="프로모션 기물 선택">
      <div className="text-sm font-semibold text-slate-100">프로모션 기물 선택</div>
      <div className="flex items-center gap-2.5">
        {(['q', 'r', 'b', 'n'] as PromotionPiece[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onChoose(t)}
            className="w-14 h-14 rounded-xl bg-[#e9dbc0] hover:bg-[#f3e8d3] border border-transparent hover:border-cyan-400 flex items-center justify-center transition-all cursor-pointer"
          >
            <ChessPieceSvg piece={{ color: 'w', type: t }} />
          </button>
        ))}
      </div>
      <button type="button" onClick={onCancel} className="text-xs text-slate-400 hover:text-slate-100 cursor-pointer">
        취소
      </button>
    </div>
  </div>
);
