import React from 'react';
import type { CardGameId } from '../types/game';
import { PlayingCard } from './shared/PlayingCard';
import { ChipStack } from './shared/CardTableLayout';
import { GostopPreview } from './gostop/Preview';
import type { PlayingCardData } from './shared/types';

const c = (suit: 'S' | 'H' | 'D' | 'C', rank: number): PlayingCardData => ({ kind: 'std', suit, rank: rank as 1 });

const Felt: React.FC<{ tone: 'felt-green' | 'felt-navy'; children: React.ReactNode }> = ({ tone, children }) => (
  <div className={`${tone} relative w-full overflow-hidden`} style={{ aspectRatio: '13 / 5' }}>
    {children}
  </div>
);

const BlackjackPreview = () => (
  <Felt tone="felt-green">
    <div className="absolute left-[18%] top-[16%] flex">
      <PlayingCard card={c('S', 1)} className="w-[13%] min-w-14 -rotate-6" />
      <PlayingCard card={c('H', 13)} className="w-[13%] min-w-14 -ml-6 rotate-3" />
    </div>
    <div className="absolute right-[20%] top-[22%] flex">
      <PlayingCard card={c('D', 9)} className="w-[13%] min-w-14 rotate-2" />
      <PlayingCard faceDown className="w-[13%] min-w-14 -ml-6 rotate-6" />
    </div>
    <div className="absolute left-1/2 -translate-x-1/2 top-[12%] text-[11px] tracking-[0.3em] text-amber-100/60 font-semibold">
      BLACKJACK PAYS 3 TO 2
    </div>
    <ChipStack amount={175} className="absolute left-[47%] bottom-[14%]" />
  </Felt>
);

const OnecardPreview = () => (
  <Felt tone="felt-navy">
    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-6">
      <PlayingCard faceDown className="w-16" />
      <PlayingCard card={c('C', 7)} className="w-16 rotate-6" />
    </div>
    <div className="absolute left-[8%] top-[18%] flex">
      {[c('C', 2), c('C', 12), c('H', 7), { kind: 'joker', color: 'red' } as PlayingCardData].map((card, i) => (
        <PlayingCard key={i} card={card} className="w-14 -ml-5 first:ml-0" />
      ))}
    </div>
    <div className="absolute right-[8%] bottom-[16%] flex">
      {[0, 1, 2].map((i) => (
        <PlayingCard key={i} faceDown className="w-12 -ml-6 first:ml-0" />
      ))}
    </div>
  </Felt>
);

const HoldemPreview = () => (
  <Felt tone="felt-green">
    <div className="absolute left-1/2 top-[30%] -translate-x-1/2 flex gap-1.5">
      {[c('H', 10), c('H', 11), c('S', 4), c('H', 12)].map((card, i) => (
        <PlayingCard key={i} card={card} className="w-14" />
      ))}
      <PlayingCard faceDown className="w-14" />
    </div>
    <div className="absolute left-[10%] bottom-[10%] flex">
      <PlayingCard card={c('H', 1)} className="w-12 -rotate-6" />
      <PlayingCard card={c('H', 13)} className="w-12 -ml-4 rotate-6" />
    </div>
    <ChipStack amount={1530} className="absolute right-[12%] bottom-[12%]" />
  </Felt>
);

export const CARD_PREVIEWS: Record<CardGameId, React.FC> = {
  gostop: GostopPreview,
  blackjack: BlackjackPreview,
  onecard: OnecardPreview,
  holdem: HoldemPreview,
};
