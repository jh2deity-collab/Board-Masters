import React from 'react';
import { PlayingCardData, cardKey, cardName } from './types';

/*
 * Traditional English-pattern playing cards (블랙잭 · 원카드 · 홀덤).
 * Card faces and back are image assets in public/cards/trump (CC0 — see public/cards/CREDITS.md),
 * shown at the deck's native 2:3 ratio with a light plastic-card sheen.
 * Size the card with a width class: <PlayingCard className="w-16" … />.
 */

const BASE = `${import.meta.env.BASE_URL}cards/trump/`;
const srcFor = (card: PlayingCardData | null | undefined, back: boolean) =>
  `${BASE}${back || !card ? 'back' : cardKey(card)}.webp`;

// Warm the cache once this (lazy-loaded) module is imported, so cards never pop in mid-hand.
if (typeof Image !== 'undefined') {
  const keys = ['back', 'JK-black', 'JK-red'];
  for (const s of ['S', 'H', 'D', 'C']) for (let r = 1; r <= 13; r++) keys.push(`${s}${r}`);
  for (const k of keys) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `${BASE}${k}.webp`;
  }
}

/** Small tag on the card that moved last (shared with the other card games). */
export const RecentTag: React.FC = () => (
  <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-10 rounded-full bg-amber-300 px-1.5 py-[1px] text-[9px] font-bold leading-none text-slate-950 shadow whitespace-nowrap">방금</span>
);

export interface PlayingCardProps {
  /** Omit (or set faceDown) to show the back. */
  card?: PlayingCardData | null;
  faceDown?: boolean;
  /** Width class; height follows the 2:3 ratio. Default w-16. */
  className?: string;
  selected?: boolean;
  /** The card that moved last: gold ring and a "방금" tag. */
  recent?: boolean;
  /** Dim the card (e.g. not playable right now). */
  dimmed?: boolean;
  onClick?: () => void;
  title?: string;
}

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  faceDown,
  className = 'w-16',
  selected,
  recent,
  dimmed,
  onClick,
  title,
}) => {
  const showBack = !!faceDown || !card;
  const label = showBack ? '뒤집힌 카드' : cardName(card!);
  const body = (
    <>
      <img
        src={srcFor(card, showBack)}
        alt={label}
        draggable={false}
        decoding="async"
        className="block w-full h-full select-none rounded-[8%]"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[8%] ring-1 ring-black/15 bg-[linear-gradient(135deg,rgba(255,255,255,0.3)_0%,rgba(255,255,255,0)_36%,rgba(0,0,0,0)_70%,rgba(0,0,0,0.07)_100%)]"
      />
      {recent && <RecentTag />}
    </>
  );

  const frame = `relative aspect-[2/3] shrink-0 rounded-[8%] transition-all duration-200 shadow-[0_1px_2px_rgba(0,0,0,0.35),0_8px_18px_-8px_rgba(0,0,0,0.65)] ${
    selected ? '-translate-y-3 ring-2 ring-cyan-300 ring-offset-2 ring-offset-transparent' : recent ? 'ring-2 ring-amber-300 ring-offset-1 ring-offset-transparent shadow-[0_0_18px_rgba(252,211,77,0.5)]' : ''
  } ${dimmed ? 'opacity-45 saturate-50' : ''} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title ?? label}
        aria-label={title ?? label}
        className={`${frame} cursor-pointer hover:-translate-y-1.5 focus-visible:-translate-y-1.5 disabled:cursor-default`}
      >
        {body}
      </button>
    );
  }
  return (
    <div className={frame} title={title}>
      {body}
    </div>
  );
};
