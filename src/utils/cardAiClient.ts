import { computeCardAI, type CardAIJob, type CardAIResult } from './cardAiCompute';

/*
 * Client for card-game AI decisions (고스톱, 원카드, 텍사스 홀덤). The search runs in a worker;
 * one decision at a time. A cancelled request terminates the worker, so a stale search never
 * delays the next one. Falls back to the main thread where workers are unavailable.
 */

export type { CardAIJob, CardAIResult };

interface Pending {
  id: number;
  resolve: (r: CardAIResult) => void;
  reject: (e: Error) => void;
}

let worker: Worker | null = null;
let workerBroken = false;
let pending: Pending | null = null;
let nextId = 1;

function cancelPending() {
  pending = null;
  worker?.terminate();
  worker = null;
}

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('../workers/cardAi.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: CardAIResult; error?: string }>) => {
      const p = pending;
      if (!p || p.id !== e.data.id) return;
      pending = null;
      if (e.data.ok) p.resolve(e.data.result as CardAIResult);
      else p.reject(new Error(e.data.error ?? 'card AI error'));
    };
    worker.onerror = () => {
      workerBroken = true;
      worker?.terminate();
      worker = null;
      const p = pending;
      pending = null;
      p?.reject(new Error('card AI worker unavailable'));
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

export interface CardAIRequest {
  promise: Promise<CardAIResult>;
  cancel: () => void;
}

export function requestCardAI(job: CardAIJob): CardAIRequest {
  const w = getWorker();
  if (!w) {
    // Main-thread fallback: the search is synchronous, so it runs once the caller awaits it.
    let cancelled = false;
    const promise = new Promise<CardAIResult>((resolve, reject) => {
      window.setTimeout(() => {
        if (cancelled) return;
        try {
          resolve(computeCardAI(job));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }, 0);
    });
    return { promise, cancel: () => (cancelled = true) };
  }

  if (pending) cancelPending();
  const id = nextId++;
  const promise = new Promise<CardAIResult>((resolve, reject) => {
    pending = { id, resolve, reject };
    w.postMessage({ id, job });
  }).catch((err: Error) => {
    // Worker died mid-search: compute on the main thread instead.
    if (workerBroken) return computeCardAI(job);
    throw err;
  });
  return {
    promise,
    cancel: () => {
      if (pending?.id === id) cancelPending();
    },
  };
}
