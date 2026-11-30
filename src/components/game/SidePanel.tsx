import React, { useCallback, useEffect, useState } from 'react';
import { IconSettings } from '../Icons';
import { IconMenu, useChrome } from './Chrome';

/*
 * Collapsible side panel shared by every game screen.
 * Closed (default): a slim rail of action buttons with 설정 on top (a row under the table on mobile).
 * Open: the full panel (level, move log / score cards …) with the same actions in its footer.
 */

export interface PanelTool {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Highlighted state (e.g. a hint is showing, or the primary action). */
  accent?: boolean;
  title?: string;
}

const STORAGE_KEY = 'bm-side-panel-open';

/** Panel open state, remembered across games and visits. Closed by default. */
export function usePanelOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpenState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setOpen = useCallback((v: boolean) => {
    setOpenState(v);
    try {
      localStorage.setItem(STORAGE_KEY, v ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }, []);
  return [open, setOpen];
}

/** Grid template for the table + panel row. On phones the closed layout is a column that fills the screen. */
export const panelGridClass = (open: boolean) =>
  open
    ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 lg:gap-10 items-start'
    : 'flex flex-col flex-1 min-h-0 gap-2 lg:grid lg:grid-cols-[minmax(0,1fr)_84px] lg:gap-6 lg:items-start';

/**
 * Extra classes for a game screen's <main>: on phones (panel closed) the whole game fits one screen —
 * full dynamic viewport height, no page scroll, clear of the home indicator.
 */
export const fitMainClass = (open: boolean) =>
  open ? '' : 'max-lg:h-[100dvh] max-lg:flex max-lg:flex-col max-lg:pt-2.5 max-lg:pb-[max(8px,env(safe-area-inset-bottom))] max-lg:px-3';

/** True at the lg breakpoint (desktop layout). */
export function useIsDesktop() {
  const q = '(min-width: 1024px)';
  const [desk, setDesk] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setDesk(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return desk;
}

const RulesIcon = () => (
  <span className="w-[18px] h-[18px] rounded-full border-[1.6px] border-current flex items-center justify-center text-[11px] font-bold leading-none">
    ?
  </span>
);

const toneClass = (t: Pick<PanelTool, 'danger' | 'accent'>) =>
  t.danger
    ? 'text-rose-300/90 hover:bg-rose-500/10'
    : t.accent
      ? 'text-emerald-200 bg-emerald-400/10 hover:bg-emerald-400/15'
      : 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]';

interface BarProps {
  tools: PanelTool[];
  onRules: () => void;
  /** Toggles the panel. */
  onSettings: () => void;
}

/** Footer toolbar of the open panel; its first button closes the panel. */
export const PanelToolbar: React.FC<BarProps> = ({ tools, onRules, onSettings }) => (
  <div className="border-t border-white/[0.06] bg-black/15 px-3 py-3">
    <div className="flex items-stretch gap-1">
      <button
        type="button"
        onClick={onSettings}
        title="설정 닫기"
        aria-expanded
        className="flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-semibold whitespace-nowrap text-cyan-200 bg-cyan-400/10 hover:bg-cyan-400/15 transition-colors cursor-pointer"
      >
        <IconSettings className="w-[18px] h-[18px]" />
        닫기
      </button>
      {tools.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={t.onClick}
          disabled={t.disabled}
          title={t.title ?? t.label}
          aria-pressed={t.accent || undefined}
          className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none ${toneClass(t)}`}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
      <button
        type="button"
        onClick={onRules}
        className="flex-1 min-w-0 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[11px] font-medium text-slate-300 hover:text-slate-50 hover:bg-white/[0.06] transition-colors cursor-pointer"
      >
        <RulesIcon />
        규칙
      </button>
    </div>
  </div>
);

/** The closed panel: a vertical rail on desktop, a button row under the table on mobile. */
export const PanelRail: React.FC<BarProps & { status?: { label: string; dot: string } }> = ({ tools, onRules, onSettings, status }) => {
  const { headerHidden, toggleHeader } = useChrome();
  const btn =
    'flex-1 lg:flex-none min-w-0 lg:w-full flex flex-col items-center justify-center gap-0.5 lg:gap-1 px-0.5 lg:px-1.5 py-1.5 lg:py-2.5 rounded-2xl text-[10px] sm:text-[10.5px] font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-30 disabled:pointer-events-none';
  return (
    <aside
      aria-label="게임 메뉴"
      className={`glass-panel rounded-[22px] p-1.5 flex flex-row lg:flex-col gap-0.5 sm:gap-1 lg:sticky ${headerHidden ? 'lg:top-6' : 'lg:top-[88px]'} animate-fade-in`}
    >
      <button
        type="button"
        onClick={toggleHeader}
        aria-pressed={!headerHidden}
        title={headerHidden ? '상단 메뉴 보이기 (게임 이동 · 효과음 · 전적)' : '상단 메뉴 숨기기'}
        className={`${btn} ${headerHidden ? 'text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]' : 'text-cyan-100 bg-cyan-400/[0.12] hover:bg-cyan-400/20'}`}
      >
        <IconMenu className="w-[18px] h-[18px]" />
        메뉴
      </button>
      <button
        type="button"
        onClick={onSettings}
        title="설정 열기 — 난이도 · 기보 · 점수"
        aria-expanded={false}
        className={`${btn} relative font-semibold text-cyan-100 bg-cyan-400/[0.12] hover:bg-cyan-400/20`}
      >
        <IconSettings className="w-[18px] h-[18px]" />
        설정
        {status && (
          <span className={`absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${status.dot}`} title={status.label} aria-label={status.label} />
        )}
      </button>
      <span className="hidden sm:block shrink-0 w-px lg:w-auto lg:h-px self-stretch bg-white/[0.06] mx-0.5 lg:mx-2 lg:my-0.5" aria-hidden />
      {tools.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={t.onClick}
          disabled={t.disabled}
          title={t.title ?? t.label}
          aria-pressed={t.accent || undefined}
          className={`${btn} ${toneClass(t)}`}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
      <button type="button" onClick={onRules} className={`${btn} text-slate-300 hover:text-slate-50 hover:bg-white/[0.06]`}>
        <RulesIcon />
        규칙
      </button>
    </aside>
  );
};
