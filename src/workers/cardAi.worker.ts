import { computeCardAI, type CardAIJob } from '../utils/cardAiCompute';

/** Runs card-game AI decisions (고스톱, 원카드, 텍사스 홀덤) off the UI thread. */
interface Request {
  id: number;
  job: CardAIJob;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = (e: MessageEvent<Request>) => {
  const { id, job } = e.data;
  try {
    ctx.postMessage({ id, ok: true, result: computeCardAI(job) });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
