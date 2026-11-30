import React from 'react';

interface UpdateBannerProps {
  onUpdate: () => void;
}

/** Shown when a new version has been downloaded. Updating is the player's choice. */
export const UpdateBanner: React.FC<UpdateBannerProps> = ({ onUpdate }) => (
  <div
    role="status"
    className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl border border-cyan-400/40 bg-[#1d1b18]/95 text-slate-100 shadow-[0_20px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl max-w-[calc(100vw-2rem)]"
  >
    <span className="w-2 h-2 rounded-full shrink-0 bg-cyan-400" />
    <p className="text-sm font-medium">새 버전이 준비되었습니다.</p>
    <button
      type="button"
      onClick={onUpdate}
      className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-sm hover:bg-cyan-500/30 cursor-pointer"
    >
      업데이트
    </button>
  </div>
);
