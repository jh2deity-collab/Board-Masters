import React from 'react';
import { CARDS, type CardInfo } from './engine';


/*
 * 화투 (hwatu) cards: traditional Korean card faces (image assets in public/cards/hwatu, by
 * Marcus Richert & Louie Mantia, CC BY-SA 4.0), a deep-red back and a plastic-card sheen.
 * viewBox 100 × 160 (5:8). Size with a width class: <HwatuCard id={0} className="w-14" />.
 */

const INK = '#17120f';
const C = { white: '#fffdf6', gold: '#d9a93b' };

/** Card face images (Korean hwatu artwork, CC BY-SA 4.0 — see public/cards/CREDITS.md). */
const faceSrc = (id: number) => `${import.meta.env.BASE_URL}cards/hwatu/${String(id).padStart(2, '0')}.webp`;

// Warm the cache once this (lazy-loaded) module is imported, so cards never pop in mid-game.
if (typeof Image !== 'undefined') {
  for (let i = 0; i < 48; i++) {
    const img = new Image();
    img.decoding = 'async';
    img.src = faceSrc(i);
  }
}

const rr = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

const OUTER = rr(0.5, 0.5, 99, 159, 8);
const RIM = rr(1.7, 1.7, 96.6, 156.6, 7);


/* ------------------------------------------------------------------ */
/* Card chrome                                                         */
/* ------------------------------------------------------------------ */

const TAG: Record<string, { text: string; color: string }> = {
  yeol: { text: '열', color: '#a9dc9a' },
  hong: { text: '띠', color: '#ff9e92' },
  cho: { text: '띠', color: '#ff9e92' },
  plain: { text: '띠', color: '#ff9e92' },
  cheong: { text: '띠', color: '#a8c4f5' },
  pi: { text: '피', color: '#efe6d2' },
  ssang: { text: '쌍피', color: '#f3cf6e' },
};

function tagFor(c: CardInfo) {
  if (c.kind === 'pi') return c.piValue === 2 ? TAG.ssang : TAG.pi;
  if (c.kind === 'tti') return TAG[c.tti ?? 'plain'];
  return TAG.yeol;
}

/** Small index chip (month + category) so cards read at a glance. */
const CornerTag: React.FC<{ c: CardInfo; gukjinRole?: 'pi' | 'meong' | null }> = ({ c, gukjinRole }) => {
  if (c.kind === 'gwang') return <Chip month={c.month} text="광" color="#f3cf6e" />;
  if (c.gukjin && gukjinRole === 'pi') return <Chip month={c.month} text="쌍피" color="#f3cf6e" />;
  if (c.gukjin && gukjinRole === 'meong') return <Chip month={c.month} text="멍" color="#a9dc9a" />;
  const t = tagFor(c);
  return <Chip month={c.month} text={t.text} color={t.color} dot={c.gukjin} />;
};

const Chip: React.FC<{ month: number; text: string; color: string; dot?: boolean }> = ({ month, text, color, dot }) => {
  const mw = month >= 10 ? 14 : 8;
  const tw = text.length * 11;
  const w = mw + tw + 8;
  return (
    <g>
      <rect x="6.5" y="7" width={w} height="16" rx="8" fill={INK} opacity="0.82" />
      <text x={10.5} y={19} fontSize="11.5" fontWeight="800" fill={C.white} fontFamily="Inter, 'Noto Sans KR', sans-serif">
        {month}
      </text>
      <text x={10.5 + mw + 1} y={18.8} fontSize="10.5" fontWeight="800" fill={color} fontFamily="'Noto Sans KR', Inter, sans-serif">
        {text}
      </text>
      {dot && <circle cx={6.5 + w + 4.5} cy="15" r="3" fill={C.gold} stroke={INK} strokeWidth="0.8" />}
    </g>
  );
};

const Sheen: React.FC<{ id: string }> = ({ id }) => (
  <>
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
        <stop offset="0.32" stopColor="#fff" stopOpacity="0.06" />
        <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.1" />
      </linearGradient>
    </defs>
    <path d={RIM} fill={`url(#${id})`} pointerEvents="none" />
  </>
);

const CardBack: React.FC = () => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <g>
      <defs>
        <radialGradient id={`hb${uid}`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#d8323a" />
          <stop offset="0.6" stopColor="#ad1d25" />
          <stop offset="1" stopColor="#7e1218" />
        </radialGradient>
        <pattern id={`hp${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 3H6" stroke="#000" strokeOpacity="0.08" strokeWidth="1" />
        </pattern>
      </defs>
      <path d={OUTER} fill="#141110" />
      <path d={RIM} fill={`url(#hb${uid})`} />
      <path d={RIM} fill={`url(#hp${uid})`} />
      <path d={rr(6.5, 6.5, 87, 147, 4.5)} fill="none" stroke="#000" strokeOpacity="0.22" strokeWidth="1" />
      <Sheen id={`hs${uid}`} />
    </g>
  );
};

const CardFront: React.FC<{ c: CardInfo; gukjinRole?: 'pi' | 'meong' | null }> = React.memo(({ c, gukjinRole }) => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <g>
      <defs>
        <clipPath id={`hc${uid}`}>
          <path d={RIM} />
        </clipPath>
      </defs>
      <path d={OUTER} fill="#141110" />
      <g clipPath={`url(#hc${uid})`}>
        <path d={RIM} fill="#fbf8ef" />
        <image href={faceSrc(c.id)} x="0" y="0" width="100" height="160" preserveAspectRatio="none" />
      </g>
      <Sheen id={`hs${uid}`} />
      <CornerTag c={c} gukjinRole={gukjinRole} />
    </g>
  );
});
CardFront.displayName = 'CardFront';

export interface HwatuCardProps {
  /** Card id 0–47; omit (or faceDown) for the back. */
  id?: number | null;
  faceDown?: boolean;
  /** Width class; the height follows the 5:8 ratio. */
  className?: string;
  selected?: boolean;
  /** Brass glow: "this one is playable / matches". */
  glow?: boolean;
  /** The card that moved last: gold ring and a "방금" tag. */
  recent?: boolean;
  dimmed?: boolean;
  /** Locked role for 9월 국진(구 멍): updates the card corner chip ('9쌍피' / '9멍'). */
  gukjinRole?: 'pi' | 'meong' | null;
  /** Optional status pill badge rendered at the bottom of the card. */
  badge?: { text: string; tone: 'gold' | 'emerald' | 'pulse' };
  onClick?: () => void;
  onHover?: (on: boolean) => void;
  disabled?: boolean;
  title?: string;
  style?: React.CSSProperties;
  elRef?: React.Ref<HTMLElement>;
}

export const hwatuLabel = (id: number) => `${CARDS[id].label} (${CARDS[id].name})`;

export const HwatuCard: React.FC<HwatuCardProps> = ({
  id,
  faceDown,
  className = 'w-14',
  selected,
  glow,
  recent,
  dimmed,
  gukjinRole,
  badge,
  onClick,
  onHover,
  disabled,
  title,
  style,
  elRef,
}) => {
  const back = faceDown || id === null || id === undefined;
  const label = back ? '뒷면' : hwatuLabel(id!);
  const badgeTone =
    badge?.tone === 'gold'
      ? 'bg-amber-300/95 text-slate-950 ring-1 ring-amber-950/30'
      : badge?.tone === 'emerald'
        ? 'bg-emerald-300/95 text-slate-950 ring-1 ring-emerald-950/30'
        : 'bg-gradient-to-r from-amber-300 to-cyan-300 text-slate-950 animate-pulse';
  const body = (
    <>
      <svg viewBox="0 0 100 160" className="w-full h-full block" role="img" aria-label={label}>
        {back ? <CardBack /> : <CardFront c={CARDS[id!]} gukjinRole={gukjinRole} />}
      </svg>
      {recent && !back && (
        <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-10 rounded-full bg-amber-300 px-1.5 py-[1px] text-[9px] font-bold leading-none text-slate-950 shadow whitespace-nowrap">방금</span>
      )}
      {badge && !back && (
        <span
          className={`pointer-events-none absolute -bottom-1.5 left-1/2 -translate-x-1/2 z-10 rounded-full px-1.5 py-[1.5px] text-[8.5px] sm:text-[9px] font-extrabold leading-none shadow-md whitespace-nowrap ${badgeTone}`}
        >
          {badge.text}
        </span>
      )}
    </>
  );
  const frame = `relative aspect-[5/8] shrink-0 rounded-[9%] transition-[transform,box-shadow,opacity,filter] duration-200 ${
    selected
      ? '-translate-y-2.5 shadow-[0_0_0_2px_#dec486,0_10px_24px_-6px_rgba(0,0,0,0.7)]'
      : glow
        ? 'shadow-[0_0_0_2px_rgba(222,196,134,0.85),0_0_16px_2px_rgba(222,196,134,0.35),0_6px_14px_-6px_rgba(0,0,0,0.6)]'
        : 'shadow-[0_1px_2px_rgba(0,0,0,0.45),0_6px_14px_-6px_rgba(0,0,0,0.65)]'
  } ${recent && !selected ? 'ring-2 ring-amber-300 ring-offset-1 ring-offset-transparent shadow-[0_0_18px_rgba(252,211,77,0.5)]' : ''} ${dimmed ? 'opacity-50 saturate-[0.6]' : ''} ${className}`;

  if (onClick) {
    return (
      <button
        ref={elRef as React.Ref<HTMLButtonElement>}
        type="button"
        onClick={onClick}
        disabled={disabled}
        onMouseEnter={onHover ? () => onHover(true) : undefined}
        onMouseLeave={onHover ? () => onHover(false) : undefined}
        onFocus={onHover ? () => onHover(true) : undefined}
        onBlur={onHover ? () => onHover(false) : undefined}
        title={title ?? label}
        aria-label={title ?? label}
        style={style}
        className={`${frame} cursor-pointer enabled:hover:-translate-y-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 disabled:cursor-default`}
      >
        {body}
      </button>
    );
  }
  return (
    <div ref={elRef as React.Ref<HTMLDivElement>} className={frame} title={title} style={style}>
      {body}
    </div>
  );
};
