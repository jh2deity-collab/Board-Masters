import { aiChooseAction, aiChooseFlip, aiGoStop } from '../cardgames/gostop/ai';
import type { GsState, HandAction } from '../cardgames/gostop/engine';
import { chooseAIMove, type AIMove } from '../cardgames/onecard/ai';
import type { OCState } from '../cardgames/onecard/engine';
import { decideAI, type AIOptions } from '../cardgames/holdem/ai';
import type { HandState, PlayerAction } from '../cardgames/holdem/engine';

/*
 * Card-game AI decisions as plain data in, plain data out, so they can run in a worker.
 * Each job names the game and the decision; the same function serves the worker and the
 * main-thread fallback.
 */

export type CardAIJob =
  | { kind: 'gostop.action'; state: GsState; level: number }
  | { kind: 'gostop.flip'; state: GsState; level: number }
  | { kind: 'gostop.go'; state: GsState; level: number }
  | { kind: 'onecard.move'; state: OCState; seat: number; level: number }
  | { kind: 'holdem.decide'; hand: HandState; level: number; opts: AIOptions };

export type CardAIResult = HandAction | number | 'go' | 'stop' | AIMove | PlayerAction;

export function computeCardAI(job: CardAIJob): CardAIResult {
  switch (job.kind) {
    case 'gostop.action':
      return aiChooseAction(job.state, job.level);
    case 'gostop.flip':
      return aiChooseFlip(job.state, job.level);
    case 'gostop.go':
      return aiGoStop(job.state, job.level);
    case 'onecard.move':
      return chooseAIMove(job.state, job.seat, job.level);
    case 'holdem.decide':
      return decideAI(job.hand, job.level, job.opts);
  }
}
