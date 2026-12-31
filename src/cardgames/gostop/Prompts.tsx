// Extracted from GostopGame.tsx: the decision prompt (고/스톱, 흔들기, 폭탄, pick) and its helpers.
import React, { useEffect, useRef, useState } from 'react';
import { CARDS, GUKJIN, type GsState, type Settlement, canSetGukjinPi, scoreCaptures } from './engine';
import { HwatuCard } from './HwatuCard';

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
  choosingGukjin: boolean;
  stopNow: Settlement | null;
  onCancel: () => void;
  onBomb: (month: number) => void;
  onShake: (card: number, shake: boolean) => void;
  onPlainPlay: (card: number) => void;
  onDecide: (go: boolean) => void;
  onChooseGukjin: (pi: boolean) => void;
  onDeferGukjin: () => void;
}> = ({
  state,
  selected,
  prompt,
  deciding,
  choosingFlip,
  choosingGukjin,
  stopNow,
  onCancel,
  onBomb,
  onShake,
  onPlainPlay,
  onDecide,
  onChooseGukjin,
  onDeferGukjin,
}) => {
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
    const hasUnchosenGukjin = state.caps[0].includes(GUKJIN) && (state.gukjinPi === null || state.gukjinPi === undefined);
    const canPi = hasUnchosenGukjin && canSetGukjinPi(state, true);
    const canMeong = hasUnchosenGukjin && canSetGukjinPi(state, false);
    body = (
      <div className="flex flex-col gap-2.5 w-full items-center">
        {hasUnchosenGukjin && (canPi || canMeong) && (
          <div className="w-full flex flex-wrap items-center justify-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-amber-300/20 text-xs">
            <span className="text-amber-200 font-semibold">9월 구 멍 확정</span>
            <span className="text-[10px] text-slate-400">(한 번 선택 시 변경 불가)</span>
            <div className="flex gap-1.5 ml-1">
              <button
                type="button"
                disabled={!canPi}
                onClick={() => onChooseGukjin(true)}
                className="px-2.5 py-1 rounded-full bg-amber-300/90 hover:bg-amber-200 text-slate-950 text-[11px] font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                피 (쌍피)
              </button>
              <button
                type="button"
                disabled={!canMeong}
                title={!canMeong ? '피(쌍피)로 계산해야 고·스톱 점수가 됩니다' : undefined}
                onClick={() => onChooseGukjin(false)}
                className="px-2.5 py-1 rounded-full bg-emerald-300/90 hover:bg-emerald-200 text-slate-950 text-[11px] font-bold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                멍 (열끗)
              </button>
            </div>
          </div>
        )}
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
  } else if (choosingGukjin) {
    const asPi = scoreCaptures(state.caps[0], true);
    const asMeong = scoreCaptures(state.caps[0], false);
    body = (
      <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 px-1">
        <div className="flex items-center gap-3 text-left">
          <HwatuCard id={GUKJIN} glow className="w-9 sm:w-11 shrink-0" />
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs sm:text-[13px] font-bold text-amber-200">9월 구 멍 역할 선택</span>
              <span className="px-1.5 py-px rounded-full bg-rose-500/20 border border-rose-300/25 text-[10px] font-semibold text-rose-200">
                확정 후 변경 불가
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
              쌍피(2피 인정 · 뺏길 수 있음) 또는 멍(열끗 · 뺏기지 않음)으로 이번 판 역할을 정합니다.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onChooseGukjin(true)}
            aria-label="구 멍 피(쌍피)로 선택"
            className="group flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-gradient-to-b from-amber-200 via-amber-300 to-amber-400 text-slate-950 shadow-[0_6px_18px_-6px_rgba(251,191,36,0.75)] hover:brightness-105 cursor-pointer transition-all"
          >
            <span className="text-xs font-extrabold leading-tight">피 (쌍피)</span>
            <span className="text-[10px] font-semibold opacity-80 tabular-nums">
              피 {asPi.counts.pi}장{asPi.pi > 0 ? ` · +${asPi.pi}점` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => onChooseGukjin(false)}
            aria-label="구 멍 멍(열끗)으로 선택"
            className="group flex flex-col items-center px-3.5 py-1.5 rounded-xl bg-gradient-to-b from-emerald-200 via-emerald-300 to-teal-400 text-slate-950 shadow-[0_6px_18px_-6px_rgba(52,211,153,0.65)] hover:brightness-105 cursor-pointer transition-all"
          >
            <span className="text-xs font-extrabold leading-tight">멍 (열끗)</span>
            <span className="text-[10px] font-semibold opacity-80 tabular-nums">
              열끗 {asMeong.counts.yeol}장{asMeong.yeol > 0 ? ` · +${asMeong.yeol}점` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={onDeferGukjin}
            title="이번 차례에는 정하지 않고 나중에 선택"
            className="px-2.5 py-1.5 rounded-xl text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] cursor-pointer transition-colors"
          >
            보류
          </button>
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


