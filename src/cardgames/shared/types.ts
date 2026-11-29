import type { CardGameId, MatchOutcome } from '../../types/game';

/** What a finished game (or hand, for chip games) reports to the app's stats. */
export interface CardResult {
  outcome: MatchOutcome;
  /** One line shown in the history, e.g. '고 2번 · 7점 승리'. */
  summary: string;
  /** Turns / hands played, for the stats total. */
  moves: number;
}

/**
 * Contract between the app and every card game screen.
 * Each game lives in src/cardgames/<id>/ and default-exports a React.FC<CardGameProps>.
 */
export interface CardGameProps {
  gameId: CardGameId;
  /** AI strength as an index on CARD_LEVELS[gameId] (engines/ladders.ts); ignore if the game has none. */
  level: number;
  onChangeLevel: (level: number) => void;
  /** Whatever the game last passed to onSaveSession (may be from an older version — validate it). */
  savedSession: unknown;
  /** Persist an in-progress game so it can be resumed; pass null when there is nothing to resume. */
  onSaveSession: (session: unknown | null) => void;
  onRecordResult: (result: CardResult) => void;
  onToast: (type: 'info' | 'success' | 'warning' | 'error', message: string) => void;
  onExit: () => void;
}

/* ------------------------------------------------------------------ */
/* Standard playing cards (블랙잭 · 원카드 · 홀덤)                       */
/* ------------------------------------------------------------------ */

export type Suit = 'S' | 'H' | 'D' | 'C';
/** 1 = Ace, 11 = J, 12 = Q, 13 = K */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export type PlayingCardData =
  | { kind: 'std'; suit: Suit; rank: Rank }
  | { kind: 'joker'; color: 'black' | 'red' };

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const SUIT_NAME: Record<Suit, string> = { S: '스페이드', H: '하트', D: '다이아몬드', C: '클로버' };
export const isRedSuit = (s: Suit) => s === 'H' || s === 'D';

export function rankLabel(r: Rank): string {
  return r === 1 ? 'A' : r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : String(r);
}

/** 52 cards, optionally with two jokers (원카드). */
export function createDeck(withJokers = false): PlayingCardData[] {
  const deck: PlayingCardData[] = [];
  for (const suit of SUITS) {
    for (let r = 1; r <= 13; r++) deck.push({ kind: 'std', suit, rank: r as Rank });
  }
  if (withJokers) deck.push({ kind: 'joker', color: 'black' }, { kind: 'joker', color: 'red' });
  return deck;
}

/** Fisher–Yates shuffle; returns a new array. */
export function shuffle<T>(items: readonly T[], rand: () => number = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cardKey(c: PlayingCardData): string {
  return c.kind === 'joker' ? `JK-${c.color}` : `${c.suit}${c.rank}`;
}

export function cardName(c: PlayingCardData): string {
  if (c.kind === 'joker') return c.color === 'red' ? '컬러 조커' : '흑백 조커';
  return `${SUIT_NAME[c.suit]} ${rankLabel(c.rank)}`;
}
