import React from 'react';
import { ChessPiece } from '../../engines/chess';

/*
 * Photoreal-style vector pieces.
 * All gradients live once in <PieceDefs/> (mounted at the app root) and are
 * referenced by id, so hundreds of stones on a board stay cheap — no filters.
 */

/* ------------------------------------------------------------------ */
/* Shared gradient definitions                                         */
/* ------------------------------------------------------------------ */

export const PieceDefs: React.FC = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden focusable="false">
    <defs>
      {/* --- Go stones --- */}
      <radialGradient id="bm-shadow" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#1e0f04" stopOpacity="0.55" />
        <stop offset="0.65" stopColor="#1e0f04" stopOpacity="0.28" />
        <stop offset="1" stopColor="#1e0f04" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="bm-slate" cx="0.5" cy="0.5" r="0.55" fx="0.36" fy="0.3">
        <stop offset="0" stopColor="#4d4b48" />
        <stop offset="0.35" stopColor="#262524" />
        <stop offset="0.8" stopColor="#0f0f0e" />
        <stop offset="1" stopColor="#050505" />
      </radialGradient>
      <radialGradient id="bm-slate-bounce" cx="0.5" cy="0.5" r="0.5" fx="0.7" fy="0.82">
        <stop offset="0" stopColor="#8a6a45" stopOpacity="0.28" />
        <stop offset="1" stopColor="#8a6a45" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="bm-shell" cx="0.5" cy="0.5" r="0.56" fx="0.38" fy="0.32">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="0.45" stopColor="#f5f2eb" />
        <stop offset="0.82" stopColor="#ddd7cb" />
        <stop offset="1" stopColor="#b4ab9c" />
      </radialGradient>
      <radialGradient id="bm-spec" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
        <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.16" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="bm-spec-soft" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </radialGradient>

      {/* --- Chess: lathe-turned boxwood & ebony (cylindrical shading) --- */}
      <linearGradient id="bm-boxwood" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stopColor="#9c7140" />
        <stop offset="0.16" stopColor="#dcbb85" />
        <stop offset="0.36" stopColor="#fff1d6" />
        <stop offset="0.5" stopColor="#f3dcb0" />
        <stop offset="0.78" stopColor="#d1ab73" />
        <stop offset="1" stopColor="#8f6434" />
      </linearGradient>
      <linearGradient id="bm-ebony" x1="0" x2="1" y1="0" y2="0">
        <stop offset="0" stopColor="#060403" />
        <stop offset="0.18" stopColor="#2a211b" />
        <stop offset="0.36" stopColor="#6a5849" />
        <stop offset="0.5" stopColor="#3a2e25" />
        <stop offset="0.8" stopColor="#1a1410" />
        <stop offset="1" stopColor="#050302" />
      </linearGradient>
      <linearGradient id="bm-top-light" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
        <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        <stop offset="1" stopColor="#000000" stopOpacity="0.22" />
      </linearGradient>
      <radialGradient id="bm-chess-shadow" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#1e0f04" stopOpacity="0.5" />
        <stop offset="1" stopColor="#1e0f04" stopOpacity="0" />
      </radialGradient>

      {/* --- Janggi: octagonal wooden pieces --- */}
      <linearGradient id="bm-jg-face" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fbf1dc" />
        <stop offset="0.45" stopColor="#efdcb6" />
        <stop offset="1" stopColor="#d7bb89" />
      </linearGradient>
      <linearGradient id="bm-jg-side" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b8935c" />
        <stop offset="1" stopColor="#7b5a31" />
      </linearGradient>
      <linearGradient id="bm-jg-bevel" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fffaf0" />
        <stop offset="1" stopColor="#b8945e" />
      </linearGradient>
    </defs>
  </svg>
);

/* ------------------------------------------------------------------ */
/* Go / Gomoku stone                                                   */
/* ------------------------------------------------------------------ */

/** Clamshell growth lines: short chords that stay inside the stone outline. */
const SHELL_LINES = Array.from({ length: 9 }, (_, i) => {
  const y = 16 + i * 8.5;
  const half = Math.sqrt(Math.max(0, 44 * 44 - (y - 50) * (y - 50))) - 3;
  const bow = 3 + (i % 3);
  return `M${50 - half} ${y} Q50 ${y - bow} ${50 + half} ${y}`;
});

export const StoneSvg: React.FC<{ color: 'b' | 'w'; className?: string }> = ({
  color,
  className = '',
}) => (
  <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} aria-hidden>
    {/* contact shadow on the board, cast down-right */}
    <ellipse cx="56" cy="58" rx="52" ry="50" fill="url(#bm-shadow)" />

    {color === 'b' ? (
      <>
        <circle cx="50" cy="50" r="47" fill="url(#bm-slate)" />
        <circle cx="50" cy="50" r="47" fill="url(#bm-slate-bounce)" />
        <ellipse cx="36" cy="30" rx="20" ry="12" transform="rotate(-32 36 30)" fill="url(#bm-spec)" />
        <circle cx="50" cy="50" r="46.4" fill="none" stroke="#ffffff" strokeOpacity="0.07" strokeWidth="1.2" />
      </>
    ) : (
      <>
        <circle cx="50" cy="50" r="47" fill="url(#bm-shell)" />
        {SHELL_LINES.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="#9b917f"
            strokeOpacity={i % 2 ? 0.06 : 0.11}
            strokeWidth={i % 3 ? 0.9 : 1.6}
          />
        ))}
        <ellipse cx="37" cy="31" rx="15" ry="9" transform="rotate(-32 37 31)" fill="url(#bm-spec-soft)" />
        <circle cx="50" cy="50" r="46.6" fill="none" stroke="#5b4a33" strokeOpacity="0.16" strokeWidth="1" />
      </>
    )}
  </svg>
);

/* ------------------------------------------------------------------ */
/* Chess — Staunton-style turned pieces                                */
/* ------------------------------------------------------------------ */

const BASE_WIDE = 'M9.5 40.6 Q9.5 36.7 13 36.2 L32 36.2 Q35.5 36.7 35.5 40.6 Z';
const BASE = 'M11 40.6 Q11 37 14 36.5 L31 36.5 Q34 37 34 40.6 Z';
const PLINTH = 'M14 36.5 Q14.5 34 17 33.5 L28 33.5 Q30.5 34 31 36.5 Z';
const PLINTH_WIDE = 'M13 36.2 Q13.5 33.6 16 33.1 L29 33.1 Q31.5 33.6 32 36.2 Z';

const CHESS_SHAPES: Record<ChessPiece['type'], { parts: string[]; circles?: [number, number, number][]; detail?: string; dots?: [number, number, number][] }> = {
  p: {
    parts: [BASE, PLINTH, 'M17.5 33.5 Q19.6 28 20.1 22.4 L24.9 22.4 Q25.4 28 27.5 33.5 Z', 'M17 22.6 Q22.5 19.8 28 22.6 Q22.5 24 17 22.6 Z'],
    circles: [[22.5, 15.6, 5.4]],
  },
  r: {
    parts: [
      BASE_WIDE,
      PLINTH_WIDE,
      'M15.6 33.1 L16.6 18.2 L28.4 18.2 L29.4 33.1 Z',
      'M14.4 18.4 L30.6 18.4 L30.6 15.8 L14.4 15.8 Z',
      'M14.2 15.8 L14.2 8.6 L17.7 8.6 L17.7 11.3 L20.7 11.3 L20.7 8.6 L24.3 8.6 L24.3 11.3 L27.3 11.3 L27.3 8.6 L30.8 8.6 L30.8 15.8 Z',
    ],
  },
  n: {
    parts: [
      BASE_WIDE,
      PLINTH_WIDE,
      'M15.2 33.1 C14.6 27.4 16 23.6 19.2 20.4 C17 19.6 13.6 20.6 12.1 19.4 C10.6 18.2 10.9 16.2 12.5 15 L18.8 10.6 C19.3 8.6 20.4 7 21.6 6.1 L22.7 8.3 C27.8 8.6 31.8 12.6 32.2 19.2 C32.6 25.2 30.6 29.6 30.6 33.1 Z',
    ],
    detail:
      'M22.7 8.3 C26.6 10.4 28.6 14.4 28.6 19.6 M23.6 10.2 C26.4 12.4 27.4 15.6 27.2 19',
    dots: [
      [20, 12.6, 0.95],
      [13.4, 16.8, 0.55],
    ],
  },
  b: {
    parts: [
      BASE,
      PLINTH,
      'M17 33.5 Q19.4 27 20 21.2 L25 21.2 Q25.6 27 28 33.5 Z',
      'M16.4 21.4 Q22.5 18.6 28.6 21.4 Q22.5 22.9 16.4 21.4 Z',
      'M22.5 6.6 C28.2 10 29.2 15.2 26.1 19.8 L18.9 19.8 C15.8 15.2 16.8 10 22.5 6.6 Z',
    ],
    circles: [[22.5, 5.1, 1.7]],
    detail: 'M25 10.6 L21.4 14.8',
  },
  q: {
    parts: [
      BASE_WIDE,
      PLINTH_WIDE,
      'M16.4 33.1 Q19 25 19.5 17.4 L25.5 17.4 Q26 25 28.6 33.1 Z',
      'M15.6 17.6 Q22.5 14.6 29.4 17.6 Q22.5 19.2 15.6 17.6 Z',
      'M16.2 15.8 L14.4 8.2 L18.6 11.2 L20.6 6.6 L22.5 10.2 L24.4 6.6 L26.4 11.2 L30.6 8.2 L28.8 15.8 Z',
    ],
    circles: [
      [14.4, 8, 1.3],
      [20.6, 6.4, 1.3],
      [24.4, 6.4, 1.3],
      [30.6, 8, 1.3],
      [22.5, 9.4, 1.1],
    ],
  },
  k: {
    parts: [
      BASE_WIDE,
      PLINTH_WIDE,
      'M16.4 33.1 Q19 25 19.5 17.4 L25.5 17.4 Q26 25 28.6 33.1 Z',
      'M15.6 17.6 Q22.5 14.6 29.4 17.6 Q22.5 19.2 15.6 17.6 Z',
      'M16.2 15.8 Q15 10.8 18.2 9.6 Q22.5 8.6 26.8 9.6 Q30 10.8 28.8 15.8 Z',
      'M21.6 1.8 H23.4 V8.8 H21.6 Z',
      'M19.4 3.7 H25.6 V5.5 H19.4 Z',
    ],
  },
};

export const ChessPieceSvg: React.FC<{ piece: ChessPiece; className?: string }> = ({
  piece,
  className = 'w-[86%] h-[86%]',
}) => {
  const white = piece.color === 'w';
  const shape = CHESS_SHAPES[piece.type];
  const fill = white ? 'url(#bm-boxwood)' : 'url(#bm-ebony)';
  const stroke = white ? '#5e3f1d' : '#000000';
  const detail = white ? '#6b4a25' : '#c8b39a';

  return (
    <svg viewBox="0 0 45 45" className={`overflow-visible ${className}`} aria-hidden>
      <ellipse cx="24" cy="40.8" rx="15" ry="3.6" fill="url(#bm-chess-shadow)" />
      <g stroke={stroke} strokeWidth="0.55" strokeLinejoin="round" strokeOpacity="0.85">
        {shape.parts.map((d, i) => (
          <path key={i} d={d} fill={fill} />
        ))}
        {shape.circles?.map(([cx, cy, r], i) => (
          <circle key={`c${i}`} cx={cx} cy={cy} r={r} fill={fill} />
        ))}
      </g>
      {/* soft key light from above, darker toward the base */}
      <g fill="url(#bm-top-light)" style={{ mixBlendMode: 'soft-light' }}>
        {shape.parts.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      {shape.detail && (
        <path
          d={shape.detail}
          fill="none"
          stroke={detail}
          strokeWidth="0.8"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />
      )}
      {shape.dots?.map(([cx, cy, r], i) => (
        <circle key={`d${i}`} cx={cx} cy={cy} r={r} fill={white ? '#3a2612' : '#d8c4aa'} />
      ))}
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/* Janggi — engraved octagonal wooden piece                            */
/* ------------------------------------------------------------------ */

const octagon = (cx: number, cy: number, r: number) => {
  const a = r * 0.414; // tan(22.5°)
  return [
    [cx - a, cy - r],
    [cx + a, cy - r],
    [cx + r, cy - a],
    [cx + r, cy + a],
    [cx + a, cy + r],
    [cx - a, cy + r],
    [cx - r, cy + a],
    [cx - r, cy - a],
  ]
    .map((p) => p.map((n) => n.toFixed(2)).join(','))
    .join(' ');
};

const JG_SIDE = octagon(50, 54, 45);
const JG_FACE = octagon(50, 48, 45);
const JG_BEVEL = octagon(50, 48, 39.5);
const JG_SHADOW = octagon(55, 58, 46);

export const JanggiPieceSvg: React.FC<{
  label: string;
  side: 'cho' | 'han';
  className?: string;
}> = ({ label, side, className = 'w-full h-full' }) => {
  const ink = side === 'cho' ? '#17604f' : '#a8281f';
  const inkDeep = side === 'cho' ? '#0b3a30' : '#6e140e';

  return (
    <svg viewBox="0 0 100 100" className={`overflow-visible ${className}`} aria-hidden>
      <polygon points={JG_SHADOW} fill="url(#bm-shadow)" />
      {/* thickness */}
      <polygon points={JG_SIDE} fill="url(#bm-jg-side)" />
      {/* top face */}
      <polygon points={JG_FACE} fill="url(#bm-jg-face)" stroke="#8a6537" strokeOpacity="0.55" strokeWidth="1" />
      {/* subtle wood grain */}
      <g stroke="#a27b45" strokeOpacity="0.14" strokeWidth="1" fill="none">
        <path d="M18 30 C40 26 60 34 82 28" />
        <path d="M12 46 C38 41 62 52 88 45" />
        <path d="M14 62 C36 58 64 68 86 61" />
        <path d="M22 76 C42 72 58 80 78 75" />
      </g>
      {/* bevel ring */}
      <polygon points={JG_BEVEL} fill="none" stroke="url(#bm-jg-bevel)" strokeWidth="2.2" strokeOpacity="0.9" />
      <polygon points={JG_BEVEL} fill="none" stroke={ink} strokeOpacity="0.28" strokeWidth="0.8" />

      {/* engraved character: highlight below-right, dark inner edge above-left, ink fill */}
      <g
        fontFamily="'Noto Serif KR', 'Batang', serif"
        fontWeight="900"
        fontSize="46"
        textAnchor="middle"
        dominantBaseline="central"
      >
        <text x="50.9" y="49.6" fill="#fffaf0" fillOpacity="0.85">
          {label}
        </text>
        <text x="49.4" y="47.6" fill={inkDeep}>
          {label}
        </text>
        <text x="50" y="48.4" fill={ink}>
          {label}
        </text>
      </g>
    </svg>
  );
};
