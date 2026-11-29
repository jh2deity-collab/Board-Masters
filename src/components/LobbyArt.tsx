import React from 'react';
import { GameId } from '../types/game';
import { ChessPieceSvg, JanggiPieceSvg, StoneSvg } from './pieces/Pieces';
import { ChessPiece } from '../engines/chess';

/* ------------------------------------------------------------------ */
/* Shared primitives                                                   */
/* ------------------------------------------------------------------ */

type Stone = [col: number, row: number, color: 'b' | 'w'];

interface GridProps {
  cols: number;
  rows: number;
  stones?: Stone[];
  stars?: [number, number][];
  /** Cell to mark with a small red "last move" dot */
  last?: [number, number];
  className?: string;
}

/** A kaya-wood go/gomoku board fragment with square cells. */
const WoodGrid: React.FC<GridProps> = ({ cols, rows, stones = [], stars = [], last, className = '' }) => (
  <div
    className={`relative wood-kaya ${className}`}
    style={{ aspectRatio: `${cols} / ${rows}` }}
  >
    <svg
      viewBox={`0 0 ${cols} ${rows}`}
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full"
      aria-hidden
    >
      {Array.from({ length: cols }, (_, i) => (
        <line
          key={`v${i}`}
          x1={i + 0.5}
          x2={i + 0.5}
          y1={0}
          y2={rows}
          stroke="rgba(60,35,10,0.55)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {Array.from({ length: rows }, (_, i) => (
        <line
          key={`h${i}`}
          x1={0}
          x2={cols}
          y1={i + 0.5}
          y2={i + 0.5}
          stroke="rgba(60,35,10,0.55)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>

    {stars.map(([c, r]) => (
      <span
        key={`s${c}-${r}`}
        className="absolute w-[1.4%] min-w-1 aspect-square rounded-full bg-[#3c230a]/85 -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${((c + 0.5) / cols) * 100}%`, top: `${((r + 0.5) / rows) * 100}%` }}
      />
    ))}

    {stones.map(([c, r, color]) => (
      <span
        key={`${c}-${r}`}
        className="absolute aspect-square rounded-full -translate-x-1/2 -translate-y-1/2"
        style={{
          left: `${((c + 0.5) / cols) * 100}%`,
          top: `${((r + 0.5) / rows) * 100}%`,
          width: `${(0.96 / cols) * 100}%`,
        }}
      >
        <StoneSvg color={color} className="absolute inset-0 w-full h-full" />
        {last && last[0] === c && last[1] === r && (
          <span className="absolute inset-[37%] rounded-full bg-[#d9453b]" />
        )}
      </span>
    ))}
  </div>
);

const JanggiPiece: React.FC<{ label: string; side: 'cho' | 'han'; big?: boolean }> = ({
  label,
  side,
  big,
}) => (
  <span className={`block aspect-square ${big ? 'w-[100%]' : 'w-[86%]'}`}>
    <JanggiPieceSvg label={label} side={side} />
  </span>
);

/* ------------------------------------------------------------------ */
/* Per-game previews (used at the top of each lobby card)              */
/* ------------------------------------------------------------------ */

const GomokuPreview = () => (
  <WoodGrid
    cols={13}
    rows={5}
    stars={[[3, 1], [9, 1], [3, 3], [9, 3]]}
    last={[8, 4]}
    stones={[
      [4, 0, 'b'],
      [5, 1, 'b'],
      [6, 2, 'b'],
      [7, 3, 'b'],
      [8, 4, 'b'],
      [6, 1, 'w'],
      [7, 1, 'w'],
      [5, 3, 'w'],
      [8, 2, 'w'],
      [4, 2, 'w'],
    ]}
    className="w-full"
  />
);

const BadukPreview = () => (
  <WoodGrid
    cols={13}
    rows={5}
    stars={[[3, 1], [9, 1], [6, 2], [3, 3], [9, 3]]}
    last={[7, 3]}
    stones={[
      [3, 1, 'b'],
      [4, 1, 'b'],
      [4, 2, 'b'],
      [5, 2, 'b'],
      [6, 3, 'b'],
      [7, 3, 'b'],
      [3, 3, 'b'],
      [10, 1, 'b'],
      [5, 1, 'w'],
      [6, 1, 'w'],
      [6, 2, 'w'],
      [7, 2, 'w'],
      [8, 3, 'w'],
      [5, 3, 'w'],
      [8, 1, 'w'],
    ]}
    className="w-full"
  />
);

const JANGGI_SETUP: { c: number; r: number; label: string; side: 'cho' | 'han'; big?: boolean }[] = [
  { c: 0, r: 0, label: '車', side: 'han' },
  { c: 1, r: 0, label: '馬', side: 'han' },
  { c: 3, r: 0, label: '士', side: 'han' },
  { c: 4, r: 1, label: '漢', side: 'han', big: true },
  { c: 5, r: 0, label: '士', side: 'han' },
  { c: 7, r: 2, label: '包', side: 'han' },
  { c: 2, r: 3, label: '兵', side: 'han' },
  { c: 6, r: 3, label: '兵', side: 'han' },
  { c: 4, r: 4, label: '卒', side: 'cho' },
  { c: 1, r: 4, label: '包', side: 'cho' },
  { c: 8, r: 4, label: '車', side: 'cho' },
];

const JanggiPreview = () => {
  const cols = 9;
  const units = 5; // visible rows of intersections
  const line = { stroke: 'rgba(60,35,10,0.6)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const };
  return (
    <div className="relative w-full wood-kaya" style={{ aspectRatio: '13 / 5' }}>
      <div className="absolute inset-y-0 left-[15.4%] right-[15.4%]">
        <svg
          viewBox={`0 0 ${cols} ${units}`}
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full"
          aria-hidden
        >
          {Array.from({ length: cols }, (_, i) => (
            <line key={`v${i}`} x1={i + 0.5} x2={i + 0.5} y1={0.5} y2={units} {...line} />
          ))}
          {Array.from({ length: units }, (_, i) => (
            <line key={`h${i}`} x1={0.5} x2={cols - 0.5} y1={i + 0.5} y2={i + 0.5} {...line} />
          ))}
          <line x1={3.5} y1={0.5} x2={5.5} y2={2.5} {...line} />
          <line x1={5.5} y1={0.5} x2={3.5} y2={2.5} {...line} />
        </svg>
        {JANGGI_SETUP.map((p) => (
          <span
            key={`${p.c}-${p.r}`}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
            style={{
              left: `${((p.c + 0.5) / cols) * 100}%`,
              top: `${((p.r + 0.5) / units) * 100}%`,
              width: `${(1 / cols) * 100}%`,
            }}
          >
            <JanggiPiece label={p.label} side={p.side} big={p.big} />
          </span>
        ))}
      </div>
    </div>
  );
};

const CHESS_ROWS: (string | null)[][] = [
  ['bP', 'bP', null, 'bQ', 'bN', 'bP', 'bP', 'bP'],
  [null, null, 'bP', 'bP', null, null, null, null],
  [null, null, 'wN', null, 'wP', null, 'wB', null],
];

const ChessPreview = () => (
  <div className="w-full grid grid-cols-8" style={{ aspectRatio: '8 / 3' }}>
    {CHESS_ROWS.flatMap((row, r) =>
      row.map((code, c) => {
        const light = (r + c) % 2 === 0;
        const piece: ChessPiece | null = code
          ? { color: code[0] as 'w' | 'b', type: code[1].toLowerCase() as ChessPiece['type'] }
          : null;
        return (
          <div
            key={`${r}-${c}`}
            className={`flex items-center justify-center ${light ? 'bg-[#e9dbc0]' : 'bg-[#a87c52]'} ${
              r === 2 && c === 4 ? 'shadow-[inset_0_0_0_100px_rgba(217,181,74,0.4)]' : ''
            }`}
          >
            {piece && <ChessPieceSvg piece={piece} />}
          </div>
        );
      })
    )}
  </div>
);

export const GamePreview: React.FC<{ gameId: GameId }> = ({ gameId }) => {
  switch (gameId) {
    case 'gomoku':
      return <GomokuPreview />;
    case 'chess':
      return <ChessPreview />;
    case 'janggi':
      return <JanggiPreview />;
    case 'baduk':
      return <BadukPreview />;
  }
};
