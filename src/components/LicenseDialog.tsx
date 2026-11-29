import React from 'react';
import { Dialog } from './game/MatchUI';

export const COPYRIGHT_YEAR = 2026;
export const COMPANY = 'SNPE.Inc.';

interface Notice {
  name: string;
  detail: string;
  license: string;
  href: string;
}

const NOTICES: { group: string; items: Notice[] }[] = [
  {
    group: '카드 그림',
    items: [
      {
        name: '화투 (Hwatu)',
        detail: 'Marcus Richert · Louie Mantia, Wikimedia Commons — 크기 조정·변환',
        license: 'CC BY-SA 4.0',
        href: 'https://creativecommons.org/licenses/by-sa/4.0/',
      },
      {
        name: '트럼프 (English pattern)',
        detail: 'Dmitry Fomin 외, Wikimedia Commons',
        license: 'CC0 1.0',
        href: 'https://creativecommons.org/publicdomain/zero/1.0/',
      },
    ],
  },
  {
    group: '오픈소스',
    items: [
      { name: 'React', detail: 'Meta Platforms, Inc.', license: 'MIT', href: 'https://github.com/facebook/react/blob/main/LICENSE' },
      { name: 'three.js', detail: '3D 체스판', license: 'MIT', href: 'https://github.com/mrdoob/three.js/blob/dev/LICENSE' },
      { name: 'Tailwind CSS', detail: 'Tailwind Labs', license: 'MIT', href: 'https://github.com/tailwindlabs/tailwindcss/blob/main/LICENSE' },
      { name: 'QR Code Generator', detail: 'Kazuhiko Arase', license: 'MIT', href: 'https://github.com/kazuhikoarase/qrcode-generator' },
    ],
  },
  {
    group: '글꼴',
    items: [
      { name: 'Noto Sans KR · Noto Serif KR', detail: 'Google Fonts', license: 'SIL OFL 1.1', href: 'https://openfontlicense.org' },
      { name: 'Inter', detail: 'Rasmus Andersson', license: 'SIL OFL 1.1', href: 'https://openfontlicense.org' },
    ],
  },
];

/** Copyright & third-party licence notices. */
export const LicenseDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Dialog open={open} onClose={onClose} label="저작권 및 라이선스" width="max-w-md">
    <div className="p-6 max-h-[min(62vh,620px)] overflow-y-auto">
      <div className="flex items-center gap-3.5">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" className="w-12 h-12 rounded-[12px] shadow-[0_8px_20px_-8px_rgba(0,0,0,0.8)]" />
        <div className="min-w-0">
          <div className="font-display text-xl font-bold text-slate-50 leading-tight">Board Masters</div>
          <div className="text-[11px] tracking-[0.16em] text-slate-500 mt-0.5">BOARD &amp; CARD GAMES</div>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-cyan-300/20 bg-cyan-400/[0.05] px-4 py-3.5">
        <div className="font-display text-[15px] font-semibold text-slate-100">
          © {COPYRIGHT_YEAR} {COMPANY}
        </div>
        <p className="mt-1 text-xs text-slate-400 leading-relaxed">
          All rights reserved. 이 앱의 소스 코드·디자인·AI 엔진의 저작권은 {COMPANY}에 있습니다. 아래 제3자 저작물은 각
          라이선스를 따릅니다.
        </p>
      </div>

      <div className="mt-5 space-y-4">
        {NOTICES.map((g) => (
          <section key={g.group}>
            <h3 className="text-[11px] font-semibold tracking-[0.14em] text-slate-500 mb-1.5">{g.group}</h3>
            <ul className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-black/15">
              {g.items.map((n) => (
                <li key={n.name} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-slate-200 truncate">{n.name}</div>
                    <div className="text-[11px] text-slate-500 truncate">{n.detail}</div>
                  </div>
                  <a
                    href={n.href}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 px-2 py-0.5 rounded-md border border-white/[0.1] text-[11px] font-medium text-slate-300 hover:border-cyan-300/50 hover:text-cyan-200 transition-colors"
                  >
                    {n.license}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="mt-5 text-[11px] text-slate-500 leading-relaxed">
        모든 게임은 점수·칩으로만 겨루며 실제 돈을 쓰지 않습니다. 기보와 전적은 이 기기 안에만 저장됩니다.
      </p>
    </div>
    <div className="px-6 py-4 flex justify-end border-t border-white/[0.06]">
      <button
        type="button"
        data-autofocus
        onClick={onClose}
        className="px-5 py-2 rounded-full bg-slate-100 hover:bg-white text-slate-950 text-sm font-semibold cursor-pointer"
      >
        확인
      </button>
    </div>
  </Dialog>
);

/** One-line copyright mark with a link to the licence dialog. */
export const CopyrightLine: React.FC<{ onOpen: () => void; className?: string }> = ({ onOpen, className = '' }) => (
  <span className={`inline-flex items-center gap-2 text-[11px] text-slate-500 ${className}`}>
    <span>
      © {COPYRIGHT_YEAR} <span className="text-slate-400 font-medium">{COMPANY}</span> All rights reserved.
    </span>
    <span className="text-slate-600" aria-hidden>
      ·
    </span>
    <button type="button" onClick={onOpen} className="underline-offset-2 hover:underline hover:text-slate-300 cursor-pointer">
      라이선스
    </button>
  </span>
);
