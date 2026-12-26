/** @file Limit the turn details and callbacks available while handling Codex notifications. */

import type { BridgeFailureReason } from '@opencrane/events-conversations-reports/failure-reasons';
import type { privateRecall } from '../../private/private-recall.ts';
import type { TurnRunnerState } from '../active/runner.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { nativeTurnTermination } from '../turn-outcome.ts';

/** Track whether a grant still needs to be removed after the last report. */
export interface GrantInstallation
{
  /** Count installations that have started but have yet to return. */
  pending: number;
  /** Ignore further output once the turn has finished. */
  terminal: boolean;
}

/** Read the progress of a turn without changing which turns may run. */
export interface TurnProgress
{
  /** Match a thread to the current turn and check for a stop or refusal. */
  state: Pick<TurnRunnerState, 'running' | 'codexTurns' | 'cancelled' | 'refusedTools'>;
  /** Admit only private items allowed by the current Recall session. */
  recalls: ReadonlyMap<string, Pick<ReturnType<typeof privateRecall>, 'permitsItem'>>;
  /** Compare final workspace files with the snapshot from the start of this turn. */
  artifactStarts: ReadonlyMap<string, Record<string, string>>;
  /** Preserve a recorded stop when a late notification arrives. */
  stoppedTurns: ReadonlySet<string>;
  /** Suppress late output while the last grant installation finishes. */
  grantInstalls: ReadonlyMap<string, GrantInstallation>;
}

/** Let a notification finish existing work without permission to start another turn. */
export interface TurnOutcomes
{
  /** Stop the current connection if a command report cannot be prepared safely. */
  closeCurrentSocket(code: number, reason: string): void;
  /** Remove the loaded tools and grant when Codex closes the thread. */
  releaseClosedThread(threadId: string, input: Turn | undefined): void;
  /** Halt an unauthorised native tool call and cancel the turn. */
  refuseTool(input: Turn, threadId: string): void;
  /** Recheck ownership after reading the workspace. */
  isActiveTurn(turnId: string): boolean;
  /** Release resources after the last report. */
  releaseTurn(turnId: string): void;
  /** Preserve the safe refusal reason and the evidence that native work has stopped. */
  failTurn(
    input: Turn,
    reason?: BridgeFailureReason,
    termination?: ReturnType<typeof nativeTurnTermination>,
  ): void;
}
