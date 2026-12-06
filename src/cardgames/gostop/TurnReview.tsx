import React from 'react';
import { HwatuCard } from './HwatuCard';
import type { TurnRecord } from './engine';

/** Turn-by-turn review: each finished turn with the cards it placed, flipped and took (newest first). */
export const TurnReview: React.FC<{ history: TurnRecord[] }> = ({ history }) => {
  if (history.length === 0) return <p className="p-6 text-sm text-slate-400">아직 끝난 턴이 없습니다.</p>;
  return (
    <div className="max-h-[70vh] overflow-y-auto p-4 space-y-2">
      <div className="text-[11px] tracking-[0.14em] text-slate-500 mb-1">턴 기록 · 최근 {history.length}턴</div>
      {history
        .slice()
        .reverse()
        .map((r, i) => (
          <div key={`${r.turn}-${i}`} className="flex items-center gap-2 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2">
            <span className={`w-14 shrink-0 text-[11px] font-semibold ${r.player === 0 ? 'text-cyan-200' : 'text-rose-200'}`}>
              {r.turn}턴 · {r.player === 0 ? '나' : 'AI'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {r.played.map((id) => (
                <HwatuCard key={`p${id}`} id={id} className="w-7" />
              ))}
              {r.flip !== null && (
                <>
                  <span className="text-slate-500 text-xs">→</span>
                  <HwatuCard id={r.flip} className="w-7" />
                </>
              )}
            </div>
            <div className="ml-auto flex items-center gap-0.5 min-w-0 overflow-hidden">
              {r.captured.length === 0 ? (
                <span className="text-[11px] text-slate-500">획득 없음</span>
              ) : (
                r.captured.map((id) => <HwatuCard key={`c${id}`} id={id} className="w-4" />)
              )}
            </div>
          </div>
        ))}
    </div>
  );
};


