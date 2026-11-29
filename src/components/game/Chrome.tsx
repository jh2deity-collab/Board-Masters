import React, { createContext, useContext } from 'react';

/**
 * App chrome state shared with game screens: the top menu bar is hidden by default
 * while a game is open, and game screens offer a 메뉴 button to bring it back.
 */
export interface ChromeState {
  headerHidden: boolean;
  toggleHeader: () => void;
}

export const ChromeCtx = createContext<ChromeState>({ headerHidden: false, toggleHeader: () => {} });
export const useChrome = () => useContext(ChromeCtx);

export const IconMenu: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
    <path d="M4 7h16M4 12h16M4 17h10" />
  </svg>
);

/** Small pill that shows / hides the top menu bar (used in the open side panel's header). */
export const MenuToggle: React.FC = () => {
  const { headerHidden, toggleHeader } = useChrome();
  return (
    <button
      type="button"
      onClick={toggleHeader}
      aria-pressed={!headerHidden}
      title={headerHidden ? '상단 메뉴 보이기' : '상단 메뉴 숨기기'}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10.5px] font-medium transition-colors cursor-pointer ${
        headerHidden
          ? 'border-white/[0.1] text-slate-400 hover:text-slate-100 hover:border-white/[0.2]'
          : 'border-cyan-300/40 bg-cyan-400/10 text-cyan-100'
      }`}
    >
      <IconMenu className="w-3 h-3" />
      메뉴
    </button>
  );
};
