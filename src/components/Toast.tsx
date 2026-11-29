import React from 'react';
import { ToastMessage } from '../types/game';
import { IconClose } from './Icons';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const TONE: Record<ToastMessage['type'], string> = {
  info: 'border-white/[0.1] bg-[#1d1b18]/95 text-slate-100',
  success: 'border-emerald-400/40 bg-[#1d1b18]/95 text-emerald-100',
  warning: 'border-amber-400/45 bg-[#1d1b18]/95 text-amber-100',
  error: 'border-rose-400/45 bg-[#1d1b18]/95 text-rose-100',
};

const DOT: Record<ToastMessage['type'], string> = {
  info: 'bg-cyan-400',
  success: 'bg-emerald-400',
  warning: 'bg-amber-400',
  error: 'bg-rose-400',
};

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl border shadow-[0_20px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl transition-all ${TONE[toast.type]}`}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[toast.type]}`} />
          <p className="text-sm font-medium flex-1 leading-snug">{toast.message}</p>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="text-slate-400 hover:text-white transition-colors p-0.5 cursor-pointer"
            aria-label="알림 닫기"
          >
            <IconClose className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
