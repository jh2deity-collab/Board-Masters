import type { BoardGameId as GameId } from '../types/game';
import { computeAIMove, type AIGameState, type AIMove } from './aiCompute';

/**
 * Asks the AI worker for a move. One search runs at a time; cancelling a pending
 * request terminates the worker so a stale search never delays the next one.
 * Falls back to the main thread where workers are unavailable.
 */

interface Pending {
  id: number;
  resolve: (m: AIMove) => void;
  reject: (e: Error) => void;
}

let worker: Worker | null = null;
let workerBroken = false;
let pending: Pending | null = null;
let nextId = 1;

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../workers/ai.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; move?: AIMove; error?: string }>) => {
      const p = pending;
      if (!p || p.id !== e.data.id) return;
      pending = null;
      if (e.data.ok) p.resolve(e.data.move ?? null);
      else p.reject(new Error(e.data.error ?? 'AI worker error'));
    };
    worker.onerror = () => {
      // Worker failed to load or crashed: finish this request on the main thread from now on
      workerBroken = true;
      worker?.terminate();
      worker = null;
      const p = pending;
      pending = null;
      p?.reject(new Error('AI worker unavailable'));
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

export interface AIRequest {
  promise: Promise<AIMove>;
  cancel: () => void;
}

export function requestAIMove(gameId: GameId, state: AIGameState): AIRequest {
  const id = nextId++;
  const w = getWorker();

  if (!w) {
    // Main-thread fallback: yield one frame so the "thinking" state can paint first
    let cancelled = false;
    const promise = new Promise<AIMove>((resolve, reject) => {
      window.setTimeout(() => {
        if (cancelled) return;
        try {
          resolve(computeAIMove(gameId, state));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }, 16);
    });
    return { promise, cancel: () => (cancelled = true) };
  }

  // A newer request supersedes an older one
  if (pending) cancelPending();

  const promise = new Promise<AIMove>((resolve, reject) => {
    pending = { id, resolve, reject };
    w.postMessage({ id, gameId, state });
  }).catch((err: Error) => {
    // Worker died mid-search: retry once on the main thread
    if (workerBroken) return computeAIMove(gameId, state);
    throw err;
  });

  return {
    promise,
    cancel: () => {
      if (pending?.id === id) cancelPending();
    },
  };
}

function cancelPending() {
  pending = null; // the promise simply never settles; callers ignore it after cancel
  worker?.terminate();
  worker = null;
}
