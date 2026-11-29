import React from 'react';
import { HwatuCard } from './HwatuCard';

const FAN = [0, 8, 28, 40, 44]; // the five 광
const ROT = [-20, -10, 0, 10, 20];

/** Lobby preview for 고스톱: a fan of the five 광 on wine felt, with the pile and a 홍단 beside it. */
export const GostopPreview: React.FC = () => (
  <div className="felt-wine relative w-full overflow-hidden" style={{ aspectRatio: '13 / 5' }}>
    <div className="absolute left-[30%] top-[52%] -translate-x-1/2 -translate-y-1/2 w-[11%]">
      {FAN.map((id, i) => (
        <div
          key={id}
          className="absolute left-0 top-0 w-full"
          style={{ transform: `translate(${(i - 2) * 38}%, ${Math.abs(i - 2) * 6 - 50}%) rotate(${ROT[i]}deg)`, transformOrigin: '50% 120%' }}
        >
          <HwatuCard id={id} className="w-full" />
        </div>
      ))}
    </div>
    <div className="absolute right-[13%] top-1/2 -translate-y-1/2 flex items-center gap-[6%] w-[30%]">
      <div className="relative w-[34%]">
        <div className="absolute inset-0 translate-x-[8%] -translate-y-[5%]">
          <HwatuCard faceDown className="w-full" />
        </div>
        <div className="absolute inset-0 translate-x-[4%] -translate-y-[2.5%]">
          <HwatuCard faceDown className="w-full" />
        </div>
        <HwatuCard faceDown className="w-full" />
      </div>
      <HwatuCard id={5} className="w-[34%] rotate-6" />
      <HwatuCard id={29} className="w-[34%] -rotate-3 -ml-[12%] mt-[14%]" />
    </div>
    <div className="absolute left-1/2 -translate-x-1/2 top-[7%] text-[10px] tracking-[0.35em] text-amber-100/60 font-semibold">
      花鬪 · GO-STOP
    </div>
  </div>
);
