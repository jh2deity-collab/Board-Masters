import React, { useState } from 'react';
import {
  ALL_GAME_IDS,
  DIFFICULTY_META,
  GAME_CATALOG,
  GameId,
  GameStats,
  MatchRecord,
} from '../types/game';
import { IconClose, IconTrash, IconTrophy } from './Icons';

interface StatsModalProps {
  open: boolean;
  onClose: () => void;
  stats: Record<GameId, GameStats>;
  history: MatchRecord[];
  onResetAll: () => void;
}

const GAME_IDS = ALL_GAME_IDS;

export const StatsModal: React.FC<StatsModalProps> = ({
  open,
  onClose,
  stats,
  history,
  onResetAll,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="전적 및 대국 기록"
    >
      <div className="animate-fade-up glass-panel rounded-[24px] w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-7 py-5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <IconTrophy className="w-5 h-5 text-cyan-400" />
            <h2 className="font-display text-xl font-bold text-slate-50">전적과 대국 기록</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmReset(false);
              onClose();
            }}
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-50 hover:bg-white/[0.06] transition-colors cursor-pointer"
            aria-label="닫기"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-7 py-6 overflow-y-auto space-y-7">
          {/* Per-game cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {GAME_IDS.map((id) => {
              const s = stats[id];
              const total = s.wins + s.losses + s.draws;
              const rate = total > 0 ? Math.round((s.wins / total) * 100) : 0;
              return (
                <div
                  key={id}
                  className="rounded-2xl bg-black/20 border border-white/[0.05] p-4 space-y-1.5"
                >
                  <div className="text-xs font-semibold text-slate-300">
                    {GAME_CATALOG[id].name}
                  </div>
                  <div className="font-display text-2xl font-semibold text-slate-50 tabular-nums">{rate}%</div>
                  <div className="font-mono-tech text-[11px] text-slate-400">
                    <span className="text-emerald-400">{s.wins}승</span>{' '}
                    <span className="text-rose-400">{s.losses}패</span>{' '}
                    <span className="text-slate-500">{s.draws}무</span>
                  </div>
                  <div className="font-mono-tech text-[10px] text-cyan-300/90">
                    최고 {s.bestStreak}연승
                  </div>
                </div>
              );
            })}
          </div>

          {/* Recent Match History */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="eyebrow">최근 대국</h3>
              <span className="font-mono-tech text-xs text-slate-500">
                최근 {history.length}건 (localStorage 저장)
              </span>
            </div>

            {history.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/[0.08] py-10 text-center space-y-1.5">
                <p className="text-sm font-medium text-slate-400">아직 완료된 대국 기록이 없습니다.</p>
                <p className="text-xs text-slate-500">
                  AI와 첫 대국을 마치면 승패와 요약이 이곳에 자동으로 기록됩니다.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {history.map((item) => {
                  const outcomeBadge =
                    item.outcome === 'win'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                      : item.outcome === 'loss'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
                        : 'bg-slate-700/40 text-slate-300 border-slate-600/40';
                  const outcomeText =
                    item.outcome === 'win' ? '승리' : item.outcome === 'loss' ? '패배' : '무승부';
                  const dateLabel = new Date(item.finishedAt).toLocaleString('ko-KR', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-2xl bg-black/20 border border-white/[0.04] px-4 py-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${outcomeBadge}`}
                        >
                          {outcomeText}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-white">
                              {GAME_CATALOG[item.gameId].name}
                            </span>
                            <span className="font-mono-tech text-[10px] px-2 py-0.5 rounded-full border border-white/[0.08] text-slate-400">
                              {item.levelLabel ?? DIFFICULTY_META[item.difficulty].label}
                            </span>
                            <span className="font-mono-tech text-[11px] text-slate-500">
                              {item.moves}수
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-0.5">{item.summary}</p>
                        </div>
                      </div>
                      <span className="font-mono-tech text-[11px] text-slate-500 shrink-0">
                        {dateLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-7 py-4 border-t border-white/[0.06] bg-black/15 flex items-center justify-between">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
            >
              <IconTrash className="w-3.5 h-3.5" />
              모든 전적 및 저장 데이터 초기화
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-rose-300 font-medium">정말 초기화할까요?</span>
              <button
                type="button"
                onClick={() => {
                  onResetAll();
                  setConfirmReset(false);
                }}
                className="px-3 py-1 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
              >
                초기화
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1 rounded-full border border-white/[0.1] text-slate-300 text-xs cursor-pointer"
              >
                취소
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setConfirmReset(false);
              onClose();
            }}
            className="px-5 py-2 rounded-full bg-slate-100 hover:bg-white text-xs font-semibold text-slate-950 transition-colors cursor-pointer"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
