import type { GsState, HandAction } from '../cardgames/gostop/engine';
import { aiChooseAction, aiChooseFlip, aiGoStop } from '../cardgames/gostop/ai';

/** Runs 고스톱 AI decisions off the UI thread, so a deep search never freezes the table. */
export type CardAIOp = 'action' | 'flip' | 'go';

interface Request {
  id: number;
  op: CardAIOp;
  state: GsState;
  level: number;
}

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage: (msg: unknown) => void;
};

ctx.onmessage = (e: MessageEvent<Request>) => {
  const { id, op, state, level } = e.data;
  try {
    let result: HandAction | number | 'go' | 'stop';
    if (op === 'action') result = aiChooseAction(state, level);
    else if (op === 'flip') result = aiChooseFlip(state, level);
    else result = aiGoStop(state, level);
    ctx.postMessage({ id, ok: true, result });
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
