/*
 * Compact card encoding for the hold'em engine.
 * A card is an int 0–51: (rank − 2) × 4 + suit, rank 2–14 (14 = Ace), suit 0–3 = S H D C.
 */
import type { PlayingCardData, Rank, Suit } from '../shared/types';

export type Card = number;

const SUIT_ORDER: readonly Suit[] = ['S', 'H', 'D', 'C'];

export const rankOf = (c: Card): number => (c >> 2) + 2;
export const suitOf = (c: Card): number => c & 3;
export const makeCard = (rank: number, suit: number): Card => (rank - 2) * 4 + suit;

/** Convert to the shared PlayingCard data (Ace = rank 1 there). */
export function toPlayingCard(c: Card): PlayingCardData {
  const r = rankOf(c);
  return { kind: 'std', suit: SUIT_ORDER[suitOf(c)], rank: (r === 14 ? 1 : r) as Rank };
}

const RANK_CHAR = '??23456789TJQKA';
const SUIT_CHAR = 'shdc';

/** 'As', 'Td', '7c' … (used in tests and logs). */
export function cardStr(c: Card): string {
  return RANK_CHAR[rankOf(c)] + SUIT_CHAR[suitOf(c)];
}

export function parseCard(s: string): Card {
  const r = RANK_CHAR.indexOf(s[0].toUpperCase());
  const su = SUIT_CHAR.indexOf(s[1].toLowerCase());
  if (r < 2 || su < 0) throw new Error(`bad card ${s}`);
  return makeCard(r, su);
}

export const parseCards = (s: string): Card[] => s.trim().split(/\s+/).filter(Boolean).map(parseCard);

/** Rank label for hand descriptions. */
export function rankText(r: number): string {
  return r === 14 || r === 1 ? 'A' : r === 13 ? 'K' : r === 12 ? 'Q' : r === 11 ? 'J' : String(r);
}

/** Deterministic PRNG for tests and simulations. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function freshDeck(rand: () => number = Math.random): Card[] {
  const d: Card[] = [];
  for (let i = 0; i < 52; i++) d.push(i);
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = d[i];
    d[i] = d[j];
    d[j] = t;
  }
  return d;
}
