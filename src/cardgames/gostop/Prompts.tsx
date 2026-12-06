// Extracted from GostopGame.tsx: the decision prompt (고/스톱, 흔들기, 폭탄, pick) and its helpers.
import React, { useEffect, useRef, useState } from 'react';
import { CARDS, type GsState, type Settlement, scoreCaptures } from './engine';

export function josa(word: string, kind: 'ro' | 'wa'): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const fin = code >= 0 && code < 11172 ? code % 28 : 0;
  if (kind === 'wa') return word + (fin ? '과' : '와');
  return word + (fin && fin !== 8 ? '으로' : '로'); // ㄹ받침 takes 로
}

/** One line explaining a suggested move. */

export const PromptBar: React.FC<{
  state: GsState;
  selected: number | null;
  prompt: null | { type: 'bomb' | 'shake'; card: number; month: number };
  deciding: boolean;
  choosingFlip: boolean;
  stopNow: Settlement | null;
  onCancel: () => void;
  onBomb: (month: number) => void;
  onShake: (card: number, shake: boolean) => void;
  onPlainPlay: (card: number) => void;
  onDecide: (go: boolean) => void;
}> = ({ state, selected, prompt, deciding, choosingFlip, stopNow, onCancel, onBomb, onShake, onPlainPlay, onDecide }) => {
  // The prompt is a movable popup: drag the grip to place it anywhere; double-click the grip to put it back.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  // a new decision starts again at the default place
  useEffect(() => {
    setPos(null);
  }, [deciding]);
  const onGripDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    if (!pos) setPos({ x: r.left, y: r.top });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const el = boxRef.current;
    if (!d || !el) return;
    const x = Math.min(Math.max(4, e.clientX - d.dx), window.innerWidth - el.offsetWidth - 4);
    const y = Math.min(Math.max(4, e.clientY - d.dy), window.innerHeight - el.offsetHeight - 4);
    setPos({ x, y });
  };
  const onGripUp = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  let body: React.ReactNode = null;
  if (deciding && stopNow) {
    const base = scoreCaptures(state.caps[0], state.gukjinPi).base;
    const go = state.goCount[0];
    body = (
      <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-5">
        <div className="text-center sm:text-left">
          <div className="text-[11px] tracking-[0.18em] text-cyan-300/90">{go ? `${go}고 이후` : '7점 달성'}</div>
          <div className="text-sm text-slate-100 mt-0.5">
            현재 <b className="tabular-nums">{base}점</b> · 지금 스톱하면{' '}
            <b className="text-cyan-200 tabular-nums">{stopNow.total}점</b>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">고 하면 +1점{go + 1 >= 3 ? ` · ${go + 1}고 ×${2 ** (go - 1)}` : ''}, 상대가 나면 고박</div>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => onDecide(true)}
            className="px-6 py-2.5 rounded-full bg-gradient-to-b from-cyan-300 to-cyan-500 text-slate-950 text-sm font-bold shadow-[0_6px_18px_-6px_rgba(208,173,98,0.7)] hover:brightness-105 cursor-pointer"
          >
            고 <span className="text-[10px] opacity-60 ml-0.5">G</span>
          </button>
          <button
            type="button"
            onClick={() => onDecide(false)}
            className="px-6 py-2.5 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-sm font-bold cursor-pointer"
          >
            스톱 <span className="text-[10px] opacity-50 ml-0.5">S</span>
          </button>
        </div>
      </div>
    );
  } else if (choosingFlip) {
    body = <div className="text-sm text-slate-100">뒤집은 패가 두 장과 맞습니다 · <b className="text-cyan-200">가져올 패를 바닥에서 고르세요</b></div>;
  } else if (selected !== null) {
    body = (
      <div className="flex items-center gap-3">
        <span className="text-sm text-slate-100">
          {josa(CARDS[selected].label, 'wa')} 맞는 패가 두 장 · <b className="text-cyan-200">바닥에서 가져올 패를 고르세요</b>
        </span>
        <button type="button" onClick={onCancel} className="px-3 py-1 rounded-full border border-white/15 text-xs text-slate-300 hover:bg-white/[0.06] cursor-pointer">
          취소
        </button>
      </div>
    );
  } else if (prompt) {
    const m = prompt.month;
    body =
      prompt.type === 'bomb' ? (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <span className="text-sm text-slate-100">
            {m}월 세 장 + 바닥 한 장 · <b className="text-cyan-200">폭탄</b>으로 네 장을 모두 먹을까요?
          </span>
          <div className="flex gap-2">
            <PromptBtn primary onClick={() => onBomb(m)}>
              폭탄
            </PromptBtn>
            <PromptBtn onClick={() => onPlainPlay(prompt.card)}>한 장만 내기</PromptBtn>
            <PromptBtn ghost onClick={onCancel}>
              취소
            </PromptBtn>
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <span className="text-sm text-slate-100">
            {m}월이 세 장 · <b className="text-cyan-200">흔들기</b>를 하면 이길 때 점수 ×2
          </span>
          <div className="flex gap-2">
            <PromptBtn primary onClick={() => onShake(prompt.card, true)}>
              흔들기
            </PromptBtn>
            <PromptBtn onClick={() => onShake(prompt.card, false)}>그냥 내기</PromptBtn>
            <PromptBtn ghost onClick={onCancel}>
              취소
            </PromptBtn>
          </div>
        </div>
      );
  }
  if (!body) return null;
  return (
    <div
      ref={boxRef}
      className={`gs-rise z-40 w-[min(calc(100vw-2rem),560px)] px-4 pb-3 pt-1.5 rounded-2xl bg-[#17110f]/92 border border-cyan-300/25 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] backdrop-blur-sm flex flex-col items-center text-center ${
        pos ? 'fixed' : 'absolute left-1/2 -translate-x-1/2 bottom-full mb-2'
      }`}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      role="dialog"
      aria-label="선택"
    >
      <div
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripUp}
        onDoubleClick={() => setPos(null)}
        title="끌어서 옮기기 · 더블클릭: 원래 위치"
        className="mb-1 flex items-center gap-1.5 px-6 py-0.5 cursor-move select-none touch-none text-[10px] text-slate-500 hover:text-slate-300"
      >
        <span aria-hidden className="tracking-[-0.2em]">⋮⋮</span>
        <span>끌어서 옮기기</span>
      </div>
      <div className="flex justify-center w-full">{body}</div>
    </div>
  );
};

const PromptBtn: React.FC<{ primary?: boolean; ghost?: boolean; onClick: () => void; children: React.ReactNode }> = ({
  primary,
  ghost,
  onClick,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-4 py-2 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
      primary
        ? 'bg-gradient-to-b from-cyan-300 to-cyan-500 text-slate-950 hover:brightness-105'
        : ghost
          ? 'text-slate-400 hover:text-slate-200'
          : 'bg-white/[0.08] text-slate-100 hover:bg-white/[0.14]'
    }`}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------------ */
/* Result                                                               */
/* ------------------------------------------------------------------ */


