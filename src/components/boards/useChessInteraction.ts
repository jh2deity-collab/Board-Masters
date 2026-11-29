import { useEffect, useMemo, useState } from 'react';
import {
  ChessCoord,
  ChessMove,
  ChessState,
  findKing,
  getLegalMovesForSquare,
} from '../../engines/chess';

export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

/**
 * Selection / legal-target / promotion logic shared by the 2D and 3D chess boards.
 * The player always plays White.
 */
export function useChessInteraction(
  state: ChessState,
  disabled: boolean,
  onMove: (from: ChessCoord, to: ChessCoord, promotion?: PromotionPiece) => void
) {
  const [selected, setSelected] = useState<ChessCoord | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: ChessCoord; to: ChessCoord } | null>(null);

  useEffect(() => {
    setSelected(null);
    setPendingPromo(null);
  }, [state.moveLog.length, state.status]);

  const legalMoves = useMemo(() => {
    if (!selected || disabled || state.status !== 'playing') return [];
    return getLegalMovesForSquare(state, selected.row, selected.col);
  }, [selected, state, disabled]);

  const legalTargetMap = useMemo(() => {
    const map = new Map<string, ChessMove[]>();
    for (const m of legalMoves) {
      const k = `${m.to.row},${m.to.col}`;
      const list = map.get(k) ?? [];
      list.push(m);
      map.set(k, list);
    }
    return map;
  }, [legalMoves]);

  const checkedKing = useMemo(() => {
    if (!state.inCheck) return null;
    return findKing(state.board, state.turn);
  }, [state.board, state.inCheck, state.turn]);

  const handleSquareClick = (r: number, c: number) => {
    if (disabled || state.status !== 'playing' || state.turn !== 'w') return;

    const targetMoves = legalTargetMap.get(`${r},${c}`);
    if (selected && targetMoves && targetMoves.length > 0) {
      if (targetMoves.some((m) => m.promotion)) {
        setPendingPromo({ from: selected, to: { row: r, col: c } });
        return;
      }
      onMove(selected, { row: r, col: c });
      setSelected(null);
      return;
    }

    const clickedPiece = state.board[r][c];
    if (clickedPiece && clickedPiece.color === 'w') {
      setSelected(selected && selected.row === r && selected.col === c ? null : { row: r, col: c });
    } else {
      setSelected(null);
    }
  };

  const handleChoosePromo = (pieceType: PromotionPiece) => {
    if (!pendingPromo) return;
    onMove(pendingPromo.from, pendingPromo.to, pieceType);
    setPendingPromo(null);
    setSelected(null);
  };

  return {
    selected,
    legalTargetMap,
    checkedKing,
    pendingPromo,
    cancelPromo: () => setPendingPromo(null),
    handleSquareClick,
    handleChoosePromo,
  };
}
