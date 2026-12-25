/** @file Stop the bridge accepting work while a transfer of control is in progress. */

import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { BridgeStopFrame, QuietProof } from '@opencrane/events-computers-control/stop-proof';
import type { JsonObject } from '../json/message.types.ts';
import { requireBridgeGateAuthority } from './bridge-gate-authority.ts';
import type { GateBinding, GateIdentity } from './socket/gate-authority.types.ts';

const cleanupDeadlineMs = 30_000;
const cleanupPollMs = 20;

/** Track one verified takeover and the cleanup needed before acknowledging it. */
export class BridgeGate
{
  private binding: GateBinding | undefined;
  private readonly epoch = randomUUID();
  /** Turns interrupted by the transfer. */
  readonly interrupted = new Set<string>();
  /** Turns still waiting for a final report. */
  readonly awaitingTerminal = new Set<string>();
  /** Number of cleanup operations still in progress. */
  pending = 0;
  /** Whether any cleanup operation failed. */
  failed = false;

  /** Whether the bridge has accepted a transfer and closed admission. */
  get closed()
  {
    return this.binding !== undefined;
  }

  /** Verify the signed command before accepting the first or a repeated transfer. */
  close(value: JsonObject, identity: GateIdentity | undefined)
  {
    if (Object.keys(value).length !== 2 || value['type'] !== BridgeStopFrame.Request) {
      throw new Error('Invalid bridge gate');
    }
    // Check the saved computer identity before any stop or cleanup can begin.
    const next = requireBridgeGateAuthority(value['gate'], identity);
    if (this.binding && !isDeepStrictEqual(this.binding, next)) {
      throw new Error('Different bridge gate');
    }
    this.binding = next;
    return { type: BridgeStopFrame.Accepted, ...next, epoch: this.epoch };
  }

  /** Count unfinished cleanup and remember any failure. */
  async track(work: Promise<void>)
  {
    this.pending++;
    try {
      await work;
    } catch {
      // Keep failed cleanup separate from a normal terminal turn report.
      this.failed = true;
    } finally {
      this.pending--;
    }
  }

  /** Report the transfer outcome only after the required checks finish. */
  async receipt(check: () => Promise<boolean>)
  {
    const deadline = performance.now() + cleanupDeadlineMs;
    const unavailable = { type: BridgeStopFrame.Unavailable, ...this.binding, epoch: this.epoch };
    let finished = false;
    let timer: NodeJS.Timeout | undefined;
    /** Return an unavailable result when the proof deadline passes. */
    function expired(resolve: (value: typeof unavailable) => void)
    {
      timer = setTimeout(resolve, cleanupDeadlineMs, unavailable);
    }
    /** Wait for the caller to verify that work has stopped. */
    async function inspect()
    {
      while (!finished && performance.now() < deadline) {
        if (await check())
          return true;
        await delay(cleanupPollMs);
      }
      return false;
    }
    const timeout = new Promise<typeof unavailable>(expired);
    try {
      const checks = [inspect(), timeout];
      const quiet = await Promise.race(checks);
      if (quiet !== true || performance.now() >= deadline)
        return unavailable;
      const interruptedTurnIds = [...this.interrupted];
      interruptedTurnIds.sort();
      return { type: BridgeStopFrame.Quiet, ...this.binding, epoch: this.epoch,
        interruptedTurnIds, preparingTurnIds: [], runningTurnIds: [],
        loadedThreadIds: [], heldApprovalIds: [], executorProof: QuietProof.Unavailable,
        browserProof: QuietProof.Unavailable };
    } catch {
      return unavailable;
    } finally {
      finished = true;
      clearTimeout(timer);
    }
  }
}
