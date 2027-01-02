/** @file Limit stop requests to the Computer session that owns the selected turn. */

import type { BridgeGate } from '../../bridge/bridge-gate.ts';
import type { reportJournal } from '../../reports/report-journal.ts';
import type { TurnControls, TurnRunnerState } from '../active/runner.types.ts';
import type { TurnReports } from '../active/turn-reports.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { routineThreads } from '../threads/routine-threads.ts';
import type { threadLoads } from '../threads/thread-loads.ts';

/** Share the live turn, its permissions and the operations needed for cancellation. */
export interface StopControl
{
  /** Match a stop to its original turn and interrupt the process that owns it. */
  state: TurnRunnerState;
  /** Decide whether this is a single interruption or part of a Computer shutdown. */
  gate: Pick<BridgeGate, 'closed' | 'track'>;
  /** Clear private text from the journal before acknowledging a stop. */
  journal: Pick<ReturnType<typeof reportJournal>, 'reports' | 'forgetTurnText'>;
  /** Check the thread from the last start report before accepting a delayed stop. */
  reports: Pick<TurnReports, 'lastStartedReport'>;
  /** End tool requests still waiting for approval on this thread. */
  approvals: TurnControls['approvals'];
  /** Cancel preparation when the turn has no active Codex thread yet. */
  loads: Pick<ReturnType<typeof threadLoads>, 'cancel'>;
  /** Release a reserved process even when the prepared turn never started. */
  routines: Pick<ReturnType<typeof routineThreads>, 'cancel'>;
  /** Withdraw access to the selected thread through the driver that granted it. */
  dropAccess(thread: string, turn: Turn): Promise<void>;
  /** Select the Codex connection for a running turn. */
  rpcFor(turn: Turn): TurnDriver['rpc'];
}
