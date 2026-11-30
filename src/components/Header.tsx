import React, { useState } from 'react';
import { useInstallPrompt } from '../utils/pwa';
import { BOARD_GAME_IDS, CARD_GAME_IDS, GAME_CATALOG, GameId, GameMeta } from '../types/game';
import { IconGrid, IconSoundOff, IconSoundOn, IconTrophy } from './Icons';

interface HeaderProps {
  activeGame: GameId | null;
  onSelectGame: (gameId: GameId | null) => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  showCoordinates: boolean;
  onToggleCoordinates: () => void;
  onOpenStats: () => void;
  totalWins: number;
}

const ACCENT_DOT: Record<GameMeta['accent'], string> = {
  cyan: 'bg-cyan-400',
  violet: 'bg-violet-400',
  amber: 'bg-amber-400',
  emerald: 'bg-emerald-400',
  rose: 'bg-rose-400',
};

/** Compact names for the nav. */
const NAV_NAME: Partial<Record<GameId, string>> = { holdem: '홀덤' };

export const Header: React.FC<HeaderProps> = ({
  activeGame,
  onSelectGame,
  soundEnabled,
  onToggleSound,
  showCoordinates,
  onToggleCoordinates,
  onOpenStats,
  totalWins,
}) => {
  const { mode: installMode, install } = useInstallPrompt();
  const [iosHelp, setIosHelp] = useState(false);
  const iconBtn = (active: boolean) =>
    `w-9 h-9 inline-flex items-center justify-center rounded-full transition-colors cursor-pointer ${
      active
        ? 'text-slate-100 hover:bg-white/[0.06]'
        : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.04]'
    }`;

  return (
    <header className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] border-b border-white/[0.06] bg-[#131210]/80 backdrop-blur-xl">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 min-h-16 py-2.5 sm:py-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-2.5">
        {/* Brand */}
        <button
          type="button"
          onClick={() => onSelectGame(null)}
          className="flex items-center gap-3 group cursor-pointer text-left shrink-0"
        >
          <span className="relative w-8 h-8 rounded-full border border-cyan-400/40 flex items-center justify-center">
            <span className="w-3.5 h-3.5 rounded-full stone-black" />
            <span className="absolute right-[5px] top-[5px] w-2 h-2 rounded-full stone-white" />
          </span>
          <span className="hidden sm:flex flex-col leading-none">
            <span className="font-display font-bold text-[15px] text-slate-50 group-hover:text-cyan-200 transition-colors">
              Board Masters
            </span>
            <span className="text-[10px] tracking-[0.2em] uppercase text-slate-500 mt-1">
              Strategy Salon
            </span>
          </span>
        </button>

        {/* Game nav */}
        <nav
          className="order-last sm:order-none w-full sm:w-auto flex items-center gap-0.5 p-1 rounded-full bg-white/[0.03] border border-white/[0.06] overflow-x-auto"
          aria-label="게임 선택"
        >
          <button
            type="button"
            onClick={() => onSelectGame(null)}
            className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-all cursor-pointer shrink-0 ${
              activeGame === null
                ? 'bg-slate-100 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            로비
          </button>
          {BOARD_GAME_IDS.map((id) => {
            const isActive = activeGame === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectGame(id)}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-all cursor-pointer shrink-0 flex items-center justify-center gap-1.5 ${
                  isActive
                    ? 'bg-slate-100 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {isActive && <span className={`w-1.5 h-1.5 rounded-full ${ACCENT_DOT[GAME_CATALOG[id].accent]}`} />}
                {NAV_NAME[id] ?? GAME_CATALOG[id].name}
              </button>
            );
          })}
          <span className="w-px h-4 bg-white/[0.1] mx-1 shrink-0" aria-hidden />
          {CARD_GAME_IDS.map((id) => {
            const isActive = activeGame === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectGame(id)}
                className={`flex-1 sm:flex-none px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-all cursor-pointer shrink-0 flex items-center justify-center gap-1.5 ${
                  isActive
                    ? 'bg-slate-100 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {isActive && <span className={`w-1.5 h-1.5 rounded-full ${ACCENT_DOT[GAME_CATALOG[id].accent]}`} />}
                {NAV_NAME[id] ?? GAME_CATALOG[id].name}
              </button>
            );
          })}
        </nav>

        {/* Utilities */}
        <div className="relative flex items-center gap-1 shrink-0">
          {installMode && (
            <button
              type="button"
              onClick={() => (installMode === 'prompt' ? void install() : setIosHelp((v) => !v))}
              title="홈 화면에 앱 설치"
              className="mr-1 inline-flex items-center gap-1.5 pl-2.5 pr-3 py-1.5 rounded-full bg-cyan-400/15 border border-cyan-400/40 text-[12px] font-semibold text-cyan-100 hover:bg-cyan-400/25 transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
              </svg>
              앱 설치
            </button>
          )}
          {iosHelp && installMode === 'ios' && (
            <div
              role="dialog"
              aria-label="아이폰 설치 방법"
              className="absolute right-0 top-full mt-2 z-40 w-64 rounded-2xl border border-white/[0.1] bg-[#1d1b18] p-4 shadow-[0_20px_40px_-12px_rgba(0,0,0,0.8)] text-[13px] text-slate-300 leading-relaxed"
            >
              <div className="font-semibold text-slate-100 mb-1.5">아이폰·아이패드에 설치</div>
              Safari 아래쪽 <span className="text-slate-100 font-medium">공유 버튼</span>을 누른 뒤{' '}
              <span className="text-slate-100 font-medium">홈 화면에 추가</span>를 고르세요.
              <button type="button" onClick={() => setIosHelp(false)} className="mt-3 block text-xs text-cyan-200 hover:text-cyan-100 cursor-pointer">
                닫기
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCoordinates}
            title={showCoordinates ? '좌표 숨기기' : '좌표 표시'}
            className={iconBtn(showCoordinates)}
            aria-label="좌표 표시 전환"
            aria-pressed={showCoordinates}
          >
            <IconGrid className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            title={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            className={iconBtn(soundEnabled)}
            aria-label="효과음 전환"
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? (
              <IconSoundOn className="w-[18px] h-[18px]" />
            ) : (
              <IconSoundOff className="w-[18px] h-[18px]" />
            )}
          </button>
          <span className="w-px h-5 bg-white/[0.08] mx-1.5" />
          <button
            type="button"
            onClick={onOpenStats}
            className="flex items-center gap-2 pl-3 pr-3.5 py-1.5 rounded-full border border-white/[0.08] hover:border-cyan-400/40 text-[13px] font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <IconTrophy className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline text-slate-400">전적</span>
            <span className="font-mono-tech font-semibold text-slate-50">{totalWins}승</span>
          </button>
        </div>
      </div>
    </header>
  );
};
