import React from 'react';
import { StoneSvg } from '../pieces/Pieces';

/**
 * Shared "hint" marks. Deep jade reads clearly on kaya wood and on the chess squares,
 * and stays distinct from the brass used for selection and the last move.
 */
export const HINT_RGB = '47, 122, 92';
const HINT = `rgb(${HINT_RGB})`;

/** Ghost stone + soft pulsing ring on an empty intersection (오목 · 바둑). */
export const HintStone: React.FC<{ color: 'b' | 'w'; size?: string }> = ({ color, size = 'w-[96%] h-[96%]' }) => (
  <span className={`pointer-events-none absolute inset-0 m-auto ${size} z-20`} aria-hidden>
    <span
      className="absolute inset-[-14%] rounded-full animate-pulse-ring"
      style={{ boxShadow: `0 0 0 2px rgba(${HINT_RGB},0.9)` }}
    />
    <StoneSvg color={color} className="absolute inset-0 w-full h-full opacity-45" />
    <span
      className="absolute inset-[-6%] rounded-full"
      style={{ boxShadow: `0 0 0 2px ${HINT}, 0 0 10px 2px rgba(${HINT_RGB},0.45)` }}
    />
  </span>
);

/**
 * Arrow from one cell centre to another, drawn in the coordinate space of the board's
 * own viewBox. `unit` is one cell's size in those units (sets stroke and head size).
 */
export const HintArrow: React.FC<{
  viewBox: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  unit: number;
}> = ({ viewBox, from, to, unit }) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const head = unit * 0.42;
  const w = unit * 0.13;
  // stop the shaft at the head's base, and start it a little off the origin centre
  const sx = from.x + ux * unit * 0.12;
  const sy = from.y + uy * unit * 0.12;
  const bx = to.x - ux * head;
  const by = to.y - uy * head;
  const px = -uy;
  const py = ux;
  const headPts = [
    `${to.x},${to.y}`,
    `${bx + px * head * 0.62},${by + py * head * 0.62}`,
    `${bx - px * head * 0.62},${by - py * head * 0.62}`,
  ].join(' ');

  return (
    <svg
      viewBox={viewBox}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none z-30 animate-[fade-in_0.25s_ease-out]"
      aria-hidden
    >
      <circle cx={from.x} cy={from.y} r={unit * 0.4} fill="none" stroke={HINT} strokeWidth={w * 0.6} opacity={0.85} />
      <line
        x1={sx}
        y1={sy}
        x2={bx}
        y2={by}
        stroke={HINT}
        strokeWidth={w}
        strokeLinecap="round"
        opacity={0.82}
      />
      <polygon points={headPts} fill={HINT} opacity={0.88} />
    </svg>
  );
};
