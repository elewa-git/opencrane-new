/** @file Keep private launch permission tied to the asynchronous work that received it. */

import { AsyncLocalStorage } from 'node:async_hooks';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import type { JsonObject } from '../json/message.types.ts';
import type { turnRunner } from '../turns/turn-runner.ts';
import { requiredString } from '../turns/input/turn-frame.ts';
import type { Turn } from '../turns/input/turn-frame.types.ts';

type Launch = { turnId: string; conversation: string; expires: number;
  abort: AbortController; thread?: string };
/** Current launch identity for the active turn or routine preparation. */
export const privateLaunchContext = new AsyncLocalStorage<Launch>();

// Carry the authenticated turn into the driver's no-argument session opener.
/** Track pending launches so cancellation can withdraw them. */
export function launchBoundRunner(runner: ReturnType<typeof turnRunner>)
{
  const pending = new Set<Launch>();
  /** Run one operation with its launch details and remove them when it finishes. */
  async function run<Result>(input: JsonObject, work: () => Promise<Result>)
  {
    const launch: Launch = { turnId: requiredString(input, 'id'),
      conversation: requiredString(input, 'conversationId'), expires: Number(input['expiresAt']),
      abort: new AbortController() };
    pending.add(launch);
    try {
      return await privateLaunchContext.run(launch, work);
    } finally {
      pending.delete(launch);
    }
  }
  /** Bind a private start to the admitted turn identity. */
  function start(input: Turn)
  {
    if (input.executionMode !== TurnExecutionMode.Restricted)
      return runner.start(input);
    const work = runner.start.bind(runner, input);
    const identity = { id: input.id, conversationId: input.conversationId,
      expiresAt: input.expiresAt };
    return run(identity, work);
  }
  /** Carry launch details into routine preparation. */
  function prepareRoutine(input: JsonObject)
  {
    const work = runner.prepareRoutine.bind(runner, input);
    return run(input, work);
  }
  /** Mark every outstanding launch as cancelled. */
  function cancelAll()
  {
    for (const launch of pending) {
      launch.abort.abort();
    }
  }
  /** Cancel pending starts before handling a lost connection. */
  function connectionLost()
  {
    cancelAll();
    runner.connectionLost();
  }
  /** Withdraw the targeted launch before interrupting the runner. */
  function interrupt(input: JsonObject, cleared?: () => void)
  {
    for (const launch of pending) {
      if (launch.turnId === input['turnId'] && launch.conversation === input['conversationId']
        && (input['threadId'] === undefined || input['threadId'] === launch.thread)) {
        launch.abort.abort();
      }
    }
    return runner.interrupt(input, cleared);
  }
  /** Cancel pending starts when the bridge accepts a stop. */
  function stopBridge(input: JsonObject, accept: (value: JsonObject) => void)
  {
    const receipt = runner.stopBridge(input, accept);
    cancelAll();
    return receipt;
  }
  return { gate: runner.gate, start, prepareRoutine, connectionLost, interrupt, stopBridge,
    loadRecall: runner.loadRecall.bind(runner),
    acknowledge: runner.acknowledge.bind(runner), readArtifact: runner.readArtifact.bind(runner) };
}
