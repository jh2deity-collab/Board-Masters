import React from 'react';
import {
  ALL_GAME_IDS,
  AppSettings,
  BOARD_GAME_IDS,
  CARD_GAME_IDS,
  GAME_CATALOG,
  GameId,
  GameMeta,
  GameStats,
  isCardGame,
} from '../types/game';
import { JanggiFormation } from '../engines/janggi';
import { GamePreview } from './LobbyArt';
import { levelSpecFor } from '../engines/ladders';
import { CARD_PREVIEWS } from '../cardgames/previews';
import { CopyrightLine } from './LicenseDialog';

interface LobbyProps {
  stats: Record<GameId, GameStats>;
  settings: AppSettings;
  savedGames: Partial<Record<GameId, boolean>>;
  onStartGame: (gameId: GameId) => void;
  onChangeJanggiFormation: (f: JanggiFormation) => void;
  onChangeRank: (gameId: GameId, rank: number) => void;
  onOpenStats: () => void;
  onOpenLicense: () => void;
}

const ACCENT: Record<GameMeta['accent'], { text: string; dot: string; cta: string; chip: string }> = {
  cyan: {
    text: 'text-cyan-300',
    dot: 'bg-cyan-400',
    cta: 'group-hover/card:bg-cyan-400 group-hover/card:border-cyan-400',
    chip: 'bg-cyan-400/15 text-cyan-200 border-cyan-400/40',
  },
  violet: {
    text: 'text-violet-300',
    dot: 'bg-violet-400',
    cta: 'group-hover/card:bg-violet-300 group-hover/card:border-violet-300',
    chip: 'bg-violet-400/15 text-violet-200 border-violet-400/40',
  },
  amber: {
    text: 'text-amber-300',
    dot: 'bg-amber-400',
    cta: 'group-hover/card:bg-amber-400 group-hover/card:border-amber-400',
    chip: 'bg-amber-400/15 text-amber-200 border-amber-400/40',
  },
  emerald: {
    text: 'text-emerald-300',
    dot: 'bg-emerald-400',
    cta: 'group-hover/card:bg-emerald-300 group-hover/card:border-emerald-300',
    chip: 'bg-emerald-400/15 text-emerald-200 border-emerald-400/40',
  },
  rose: {
    text: 'text-rose-300',
    dot: 'bg-rose-400',
    cta: 'group-hover/card:bg-rose-300 group-hover/card:border-rose-300',
    chip: 'bg-rose-400/15 text-rose-200 border-rose-400/40',
  },
};

const SECTIONS: { title: string; eyebrow: string; ids: readonly GameId[] }[] = [
  { title: '보드게임', eyebrow: 'BOARD', ids: BOARD_GAME_IDS },
  { title: '카드게임', eyebrow: 'CARD', ids: CARD_GAME_IDS },
];

export const Lobby: React.FC<LobbyProps> = ({ stats, settings, savedGames, onStartGame, onOpenStats, onOpenLicense }) => {
  const totals = ALL_GAME_IDS.reduce(
    (acc, id) => {
      const s = stats[id];
      acc.wins += s.wins;
      acc.losses += s.losses;
      acc.draws += s.draws;
      acc.bestStreak = Math.max(acc.bestStreak, s.bestStreak);
      return acc;
    },
    { wins: 0, losses: 0, draws: 0, bestStreak: 0 }
  );
  const totalGames = totals.wins + totals.losses + totals.draws;
  const winRate = totalGames > 0 ? Math.round((totals.wins / totalGames) * 100) : 0;

  const summary = [
    { label: '총 대국', value: `${totalGames}` },
    { label: '승률', value: `${winRate}%` },
    { label: '최고 연승', value: `${totals.bestStreak}` },
  ];

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-6 lg:py-0 lg:h-[calc(100svh-65px)] lg:min-h-[600px] flex flex-col lg:justify-center gap-3.5 sm:gap-5">
      {/* ---------------------------------------------------------------- Title row */}
      <section className="animate-fade-up flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow tracking-[0.22em] text-[11px]">Board Masters</div>
          <h1 className="font-display text-[28px] sm:text-[32px] font-bold leading-tight text-slate-50 mt-1">게임 선택</h1>
          <p className="hidden lg:block text-xs text-slate-500 mt-1">모든 대국은 이 브라우저에만 저장됩니다</p>
        </div>
        <button
          type="button"
          onClick={onOpenStats}
          aria-label="전적 보기"
          className="group flex items-stretch rounded-2xl border border-white/[0.06] bg-white/[0.02] hover:border-white/[0.14] hover:bg-white/[0.04] transition-colors cursor-pointer divide-x divide-white/[0.06]"
        >
          {summary.map((item) => (
            <div key={item.label} className="px-4 py-2 text-left">
              <div className="font-display text-lg font-semibold text-slate-100 tabular-nums leading-none group-hover:text-cyan-200 transition-colors">
                {item.value}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">{item.label}</div>
            </div>
          ))}
        </button>
      </section>

      {/* ---------------------------------------------------------------- Games */}
      {SECTIONS.map((section, sIdx) => (
        <section key={section.title} aria-label={`${section.title} 목록`} className="space-y-2.5">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-300">{section.title}</h2>
            <span className="text-[10px] tracking-[0.24em] text-slate-500">{section.eyebrow}</span>
            <span className="flex-1 h-px bg-white/[0.06]" aria-hidden />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
            {section.ids.map((id, idx) => {
              const meta = GAME_CATALOG[id];
              const accent = ACCENT[meta.accent];
              const spec = levelSpecFor(id);
              const Preview = isCardGame(id) ? CARD_PREVIEWS[id] : null;
              const g = stats[id];
              const gTotal = g.wins + g.losses + g.draws;
              const hasSaved = Boolean(savedGames[id]);
              const v = settings.rankByGame[id];
              const level = spec ? `${spec.label(v)} · ${spec.tier(v)}` : meta.boardLabel;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onStartGame(id)}
                  aria-label={`${meta.name} ${hasSaved ? '이어하기' : '시작'}`}
                  style={{ animationDelay: `${80 + (sIdx * 4 + idx) * 45}ms` }}
                  className="group/card animate-fade-up glass-panel glass-panel-hover rounded-[20px] overflow-hidden flex flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70"
                >
                  {/* Preview */}
                  <div className="relative overflow-hidden w-full">
                    <div className="transition-transform duration-700 ease-out group-hover/card:scale-[1.05]">
                      {Preview ? <Preview /> : <GamePreview gameId={id as Exclude<GameId, (typeof CARD_GAME_IDS)[number]>} />}
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#1d1b18]/85" />
                    {hasSaved && (
                      <span className="absolute top-2.5 right-2.5 flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#141311]/85 backdrop-blur text-[10px] font-medium text-slate-100">
                        <span className={`w-1.5 h-1.5 rounded-full ${accent.dot} animate-pulse`} />
                        진행 중
                      </span>
                    )}
                  </div>

                  {/* Body */}
                  <div className="px-3 sm:px-4 pt-2.5 sm:pt-3 pb-3 sm:pb-3.5 flex flex-col gap-1.5 sm:gap-2 flex-1 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent.dot}`} aria-hidden />
                        <h3 className="font-display text-base sm:text-xl font-bold text-slate-50 leading-tight truncate">{meta.name}</h3>
                      </div>
                      <span className="font-mono-tech text-[10px] sm:text-xs shrink-0">
                        <span className="text-emerald-300">{g.wins}승</span>
                        <span className="text-slate-600 mx-0.5" aria-hidden>
                          ·
                        </span>
                        <span className="text-rose-300">{g.losses}패</span>
                      </span>
                    </div>
                    <p className="hidden sm:block text-xs text-slate-400 leading-snug truncate">{meta.tagline}</p>
                    <div className="mt-auto pt-1 flex items-center justify-between gap-2">
                      <span className="text-[10px] sm:text-[11px] text-slate-500 truncate">
                        {level}
                        {gTotal > 0 && <span className="hidden sm:inline"> · 승률 {Math.round((g.wins / gTotal) * 100)}%</span>}
                      </span>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full border border-white/[0.12] text-xs font-semibold text-slate-100 group-hover/card:text-slate-950 transition-all duration-200 ${accent.cta}`}
                      >
                        {hasSaved ? '이어하기' : '시작'}
                        <span aria-hidden className="transition-transform group-hover/card:translate-x-0.5">
                          →
                        </span>
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}

      {/* Copyright (the page footer is hidden on the desktop lobby) */}
      <div className="hidden lg:flex justify-center pt-1">
        <CopyrightLine onOpen={onOpenLicense} />
      </div>
    </main>
  );
};
