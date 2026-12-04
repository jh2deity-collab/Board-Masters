import React from 'react';
import { MoveTable, ReviewBar } from './MatchUI';
import { RankPicker } from './RankPicker';
import { PanelRail, PanelToolbar } from './SidePanel';
import type { AnyGameState } from './workspaceHelpers';
import { MenuToggle } from './Chrome';
import { IconCheck, IconCopy } from '../Icons';
import { JANGGI_FORMATION_LABELS, type JanggiFormation } from '../../engines/janggi';
import { LEVELS } from '../../engines/ladders';
import type { AppSettings, BoardGameId, GameMeta } from '../../types/game';

/* The side panel of a board game: title, settings, move log. Pure presentation; the workspace owns the state. */
export interface WorkspaceSidePanelProps {
  gameId: BoardGameId;
  meta: GameMeta;
  settings: AppSettings;
  gameState: AnyGameState;
  aiThinking: boolean;
  isOver: boolean;
  headerHidden: boolean;
  hintsUsed: number;
  copiedLog: boolean;
  logContainerRef: React.RefObject<HTMLDivElement | null>;
  tools: React.ComponentProps<typeof PanelRail>['tools'];
  chessView: '3d' | '2d';
  shownPly: number;
  totalPly: number;
  reviewPly: number | null;
  reviewing: boolean;
  goToPly: (p: number) => void;
  guardRestart: (action: () => void) => void;
  handleRestart: (overrideSettings?: Partial<AppSettings>) => void;
  handleCopyMoveLog: () => void;
  setChessView: (v: '3d' | '2d') => void;
  setPanelOpen: (open: boolean) => void;
  setRulesOpen: (open: boolean) => void;
  onExit: () => void;
  onChangeRank: (gameId: BoardGameId, rank: number) => void;
  onChangeJanggiFormation: (f: JanggiFormation) => void;
}

export const WorkspaceSidePanel: React.FC<WorkspaceSidePanelProps> = (props) => {
  const {
    gameId, meta, settings, gameState, aiThinking, isOver, headerHidden, hintsUsed, copiedLog, logContainerRef,
    tools, chessView, shownPly, totalPly, reviewPly, reviewing, goToPly, guardRestart, handleRestart,
    handleCopyMoveLog, setChessView, setPanelOpen, setRulesOpen, onExit, onChangeRank, onChangeJanggiFormation,
  } = props;
  return (
        <aside className={`animate-fade-in glass-panel rounded-[24px] flex flex-col overflow-hidden lg:sticky ${headerHidden ? 'lg:top-6 lg:h-[calc(100svh-48px)]' : 'lg:top-[88px] lg:h-[calc(100svh-120px)]'} lg:max-h-[880px] lg:min-h-[560px]`}>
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
                <span className="ml-1">
                  <MenuToggle />
                </span>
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

          <PanelToolbar tools={tools} onRules={() => setRulesOpen(true)} onSettings={() => setPanelOpen(false)} />
        </aside>
  );
};
