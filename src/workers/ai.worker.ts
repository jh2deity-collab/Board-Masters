import type { BoardGameId as GameId } from '../types/game';
import { computeAIMove, type AIGameState } from '../utils/aiCompute';

/** Runs engine searches off the UI thread so deep thinking never freezes the page. */
interface Request {
  id: number;
  gameId: GameId;
  state: AIGameState;
}

// Typed narrowly so this file compiles against the app's DOM lib
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = (e: MessageEvent<Request>) => {
  const { id, gameId, state } = e.data;
  try {
    const move = computeAIMove(gameId, state);
    ctx.postMessage({ id, ok: true, move });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
