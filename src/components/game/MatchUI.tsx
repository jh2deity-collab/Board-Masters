import React, { useEffect, useRef } from 'react';
import { MoveLogItem } from '../../types/game';
import { IconStepBack, IconStepForward, IconToEnd, IconToStart } from '../Icons';

/* ------------------------------------------------------------------ */
/* Player plate — sits above (AI) and below (you) the board            */
/* ------------------------------------------------------------------ */

interface PlayerPlateProps {
  avatar: React.ReactNode;
  name: string;
  sub: string;
  active: boolean;
  thinking?: boolean;
  alert?: string | null;
  /** Replaces the sub line, e.g. the current hint. */
  note?: { tone: 'hint'; text: string } | null;
  /** Right-aligned content: captures, score, material. */
  children?: React.ReactNode;
}

export const PlayerPlate: React.FC<PlayerPlateProps> = ({
  avatar,
  name,
  sub,
  active,
  thinking,
  alert,
  note,
  children,
}) => (
  <div className="flex items-center gap-3 px-1 h-12">
    <div className="relative shrink-0">
      <div
        className={`w-10 h-10 rounded-full p-[3px] transition-all duration-300 ${
          active
            ? 'bg-gradient-to-b from-cyan-300 to-cyan-600 shadow-[0_0_18px_-2px_rgba(208,173,98,0.55)]'
            : 'bg-white/[0.08]'
        }`}
      >
        <div className="w-full h-full rounded-full bg-[#171614] flex items-center justify-center p-[3px]">
          {avatar}
        </div>
      </div>
    </div>

    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-2">
        <span
          className={`text-[15px] font-semibold truncate transition-colors ${
            active ? 'text-slate-50' : 'text-slate-400'
          }`}
        >
          {name}
        </span>
        {active && !thinking && (
          <span className="px-2 py-px rounded-full bg-cyan-400/15 text-cyan-200 text-[10px] font-semibold tracking-wide">
            차례
          </span>
        )}
        {thinking && (
          <span className="flex items-center gap-[3px] px-2 py-1 rounded-full bg-cyan-400/10" aria-label="생각 중">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-1 h-1 rounded-full bg-cyan-300 animate-bounce"
                style={{ animationDelay: `${i * 120}ms` }}
              />
            ))}
          </span>
        )}
        {alert && (
          <span className="px-2 py-px rounded-full bg-rose-500/20 text-rose-200 text-[10px] font-semibold animate-pulse">
            {alert}
          </span>
        )}
      </div>
      {note ? (
        <div key={note.text} className="text-xs font-medium text-emerald-300 truncate animate-[fade-in_0.2s_ease-out]" aria-live="polite">
          {note.text}
        </div>
      ) : (
        <div className="text-xs text-slate-500 truncate">{sub}</div>
      )}
    </div>

    <div className="shrink-0 flex items-center gap-3 text-xs text-slate-400">{children}</div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Move table — paired rows: "1  나  AI"                               */
/* ------------------------------------------------------------------ */

interface MoveTableProps {
  moves: MoveLogItem[];
  /** Plies shown on the board while reviewing (null: the live position). */
  activePly?: number | null;
  /** Jump the board to the position right after move `index` (0-based). */
  onSelect?: (ply: number) => void;
}

export const MoveTable = React.forwardRef<HTMLDivElement, MoveTableProps>(
  ({ moves, activePly = null, onSelect }, ref) => {
    const rows: { n: number; player?: { m: MoveLogItem; i: number }; ai?: { m: MoveLogItem; i: number } }[] = [];
    moves.forEach((m, i) => {
      const last = rows[rows.length - 1];
      if (m.actor === 'player' || !last || last.ai) {
        rows.push({ n: rows.length + 1, [m.actor]: { m, i } });
      } else {
        last.ai = { m, i };
      }
    });
    // index of the move whose resulting position is on the board
    const current = (activePly ?? moves.length) - 1;
    const reviewing = activePly !== null;

    const cell = (e?: { m: MoveLogItem; i: number }) => {
      if (!e) return <span className="text-slate-500">…</span>;
      const on = e.i === current;
      const future = reviewing && e.i > current;
      const body = (
        <>
          <span className="font-mono-tech font-medium">{e.m.notation}</span>
          {e.m.detail && <span className="text-[10px] text-cyan-300/90">{e.m.detail}</span>}
        </>
      );
      const tone = on
        ? reviewing
          ? 'bg-cyan-400/25 text-cyan-50 ring-1 ring-cyan-300/40'
          : 'bg-cyan-400/15 text-cyan-100'
        : future
          ? 'text-slate-500'
          : 'text-slate-200';
      if (!onSelect) {
        return <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 -mx-2 rounded-md ${tone}`}>{body}</span>;
      }
      return (
        <button
          type="button"
          data-ply={e.i + 1}
          onClick={() => onSelect(e.i + 1)}
          title={`${e.i + 1}수째 국면 보기`}
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 -mx-2 rounded-md transition-colors cursor-pointer ${tone} ${
            on ? '' : 'hover:bg-white/[0.06] hover:text-slate-50'
          }`}
        >
          {body}
        </button>
      );
    };

    return (
      <div ref={ref} className="flex-1 overflow-y-auto -mx-2 px-2">
        {rows.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 gap-1.5">
            <p className="text-sm text-slate-400">아직 둔 수가 없습니다</p>
            <p className="text-xs text-slate-500 leading-relaxed">
              첫 수를 두면 기보가 기록되고 자동 저장됩니다.
            </p>
          </div>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-[#1b1a17]">
              <tr className="text-[11px] text-slate-500">
                <th className="w-10 py-2 text-left font-medium">#</th>
                <th className="py-2 text-left font-medium">나</th>
                <th className="py-2 text-left font-medium">AI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.n} className="border-t border-white/[0.04]">
                  <td className="py-1.5 font-mono-tech text-slate-500">{r.n}</td>
                  <td className="py-1.5">{cell(r.player)}</td>
                  <td className="py-1.5">{cell(r.ai)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    );
  }
);
MoveTable.displayName = 'MoveTable';

/* ------------------------------------------------------------------ */
/* Dialog shell + confirm + result                                     */
/* ------------------------------------------------------------------ */

interface DialogProps {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
  width?: string;
  /** false: clicking the dimmed background does not close the dialog (the player must choose). */
  closeOnBackdrop?: boolean;
}

export const Dialog: React.FC<DialogProps> = ({ open, onClose, label, children, width = 'max-w-sm', closeOnBackdrop = true }) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>('button, [href], select, [tabindex]:not([tabindex="-1"])');
        if (f.length === 0) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    // focus the primary action
    window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus(), 30);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[3px] animate-[fade-in_0.18s_ease-out]"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`animate-fade-up glass-panel rounded-[24px] w-full ${width} overflow-hidden`}
      >
        {children}
      </div>
    </div>
  );
};

interface ConfirmProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  tone?: 'default' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmProps> = ({
  open,
  title,
  body,
  confirmLabel,
  tone = 'default',
  onConfirm,
  onCancel,
}) => (
  <Dialog open={open} onClose={onCancel} label={title}>
    <div className="p-6 space-y-2">
      <h2 className="font-display text-lg font-bold text-slate-50">{title}</h2>
      <p className="text-sm text-slate-400 leading-relaxed">{body}</p>
    </div>
    <div className="px-6 pb-6 flex justify-end gap-2">
      <button
        type="button"
        onClick={onCancel}
        className="px-4 py-2 rounded-full border border-white/[0.1] text-sm text-slate-300 hover:bg-white/[0.05] cursor-pointer"
      >
        취소
      </button>
      <button
        type="button"
        data-autofocus
        onClick={onConfirm}
        className={`px-4 py-2 rounded-full text-sm font-semibold cursor-pointer ${
          tone === 'danger'
            ? 'bg-rose-600 hover:bg-rose-700 text-white'
            : 'bg-slate-100 hover:bg-white text-slate-950'
        }`}
      >
        {confirmLabel}
      </button>
    </div>
  </Dialog>
);

interface ResultProps {
  open: boolean;
  outcome: 'win' | 'loss' | 'draw';
  title: string;
  reason: string;
  facts: { label: string; value: string }[];
  /** Small line under the facts, e.g. hints used. */
  note?: string;
  emblem: React.ReactNode;
  copied: boolean;
  onRematch: () => void;
  onCopy: () => void;
  onReview: () => void;
  /** Esc / backdrop; defaults to onReview. */
  onClose?: () => void;
  onExit: () => void;
}

export const ResultDialog: React.FC<ResultProps> = ({
  open,
  outcome,
  title,
  reason,
  facts,
  note,
  emblem,
  copied,
  onRematch,
  onCopy,
  onReview,
  onClose,
  onExit,
}) => {
  const tone =
    outcome === 'win'
      ? { eyebrow: 'Victory', text: 'text-cyan-300', glow: 'rgba(208,173,98,0.35)' }
      : outcome === 'loss'
        ? { eyebrow: 'Defeat', text: 'text-rose-300', glow: 'rgba(189,96,91,0.28)' }
        : { eyebrow: 'Draw', text: 'text-slate-300', glow: 'rgba(191,184,170,0.2)' };

  return (
    <Dialog open={open} onClose={onClose ?? onReview} label="대국 결과" width="max-w-md">
      <div className="relative px-8 pt-10 pb-7 text-center">
        <div
          className="absolute inset-x-0 -top-24 h-56 pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${tone.glow}, transparent)` }}
        />
        <div className="relative mx-auto w-16 h-16 mb-5">{emblem}</div>
        <div className={`relative eyebrow tracking-[0.3em] text-[11px] ${tone.text}`}>{tone.eyebrow}</div>
        <h2 className="relative font-display text-3xl font-bold text-slate-50 mt-2">{title}</h2>
        <p className="relative text-sm text-slate-400 mt-2 leading-relaxed">{reason}</p>

        <div className="relative mt-6 grid grid-cols-3 rounded-2xl border border-white/[0.06] bg-black/20 divide-x divide-white/[0.06]">
          {facts.map((f) => (
            <div key={f.label} className="py-3">
              <div className="font-display text-lg font-semibold text-slate-100 tabular-nums">{f.value}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{f.label}</div>
            </div>
          ))}
        </div>
        {note && <p className="relative mt-3 text-xs text-slate-500">{note}</p>}
      </div>

      <div className="px-8 pb-8 space-y-2.5">
        <button
          type="button"
          data-autofocus
          onClick={onRematch}
          className="w-full py-3 rounded-full bg-slate-50 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer transition-colors"
        >
          다시 대국
        </button>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onReview}
            className="py-2.5 rounded-full border border-white/[0.1] text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer"
          >
            복기하기
          </button>
          <button
            type="button"
            onClick={onCopy}
            className="py-2.5 rounded-full border border-white/[0.1] text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer"
          >
            {copied ? '복사됨 ✓' : '기보 복사'}
          </button>
          <button
            type="button"
            onClick={onExit}
            className="py-2.5 rounded-full border border-white/[0.1] text-xs font-medium text-slate-300 hover:bg-white/[0.05] cursor-pointer"
          >
            로비로
          </button>
        </div>
      </div>
    </Dialog>
  );
};

/* ------------------------------------------------------------------ */
/* Review (복기) transport: ⏮ ◀  n / N  ▶ ⏭                            */
/* ------------------------------------------------------------------ */

interface ReviewBarProps {
  ply: number;
  total: number;
  reviewing: boolean;
  onGo: (ply: number) => void;
}

export const ReviewBar: React.FC<ReviewBarProps> = ({ ply, total, reviewing, onGo }) => {
  const btn = (label: string, target: number, icon: React.ReactNode, disabled: boolean, keyHint: string) => (
    <button
      type="button"
      onClick={() => onGo(target)}
      disabled={disabled}
      aria-label={label}
      title={`${label} (${keyHint})`}
      className="w-8 h-8 flex items-center justify-center rounded-full text-slate-300 hover:text-slate-50 hover:bg-white/[0.07] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
    >
      {icon}
    </button>
  );
  return (
    <div className="flex items-center justify-between gap-2 py-2" role="group" aria-label="복기 이동">
      <div className="flex items-center">
        {btn('처음 국면', 0, <IconToStart />, ply === 0, 'Home')}
        {btn('이전 수', ply - 1, <IconStepBack />, ply === 0, '←')}
      </div>
      <div className="text-[11px] text-slate-500 tabular-nums font-mono-tech" aria-live="polite">
        {reviewing ? (
          <span className="text-cyan-200">
            {ply} <span className="text-slate-500">/ {total}</span>
          </span>
        ) : (
          <span>
            {total} / {total}
          </span>
        )}
      </div>
      <div className="flex items-center">
        {btn('다음 수', ply + 1, <IconStepForward />, ply >= total, '→')}
        {btn('현재 국면', total, <IconToEnd />, ply >= total, 'End')}
      </div>
    </div>
  );
};
