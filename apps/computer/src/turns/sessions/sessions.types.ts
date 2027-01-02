/** @file Limit each thread preparation to the session, permissions and reports for its turn. */

import type { BridgeGate } from '../../bridge/bridge-gate.ts';
import type { TurnRunnerState, TurnSignal } from '../active/runner.types.ts';
import type { TurnReports } from '../active/turn-reports.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { routineThreads } from '../threads/routine-threads.ts';
import type { threadLoads } from '../threads/thread-loads.ts';

/** Supply the current bridge and the operations needed to start or recover a thread. */
export interface SessionControl
{
  /** Keep isolated processes with their original turns while calls are outstanding. */
  state: Pick<TurnRunnerState, 'preparing' | 'running' | 'cancelled' | 'sessions'>;
  /** Block new work during transfer and record any unexpected session closure. */
  gate: Pick<BridgeGate, 'closed' | 'failed'>;
  /** Open a private connection or use the Computer's ordinary connection. */
  driver: Pick<TurnDriver, 'credential' | 'privateSession' | 'rpc'>;
  /** Match a thread to the last saved start and report any private process exit. */
  reports: Pick<TurnReports, 'lastThreadReport' | 'lastStartedReport' | 'appendReport'>;
  /** Prepare the authorised tools with the selected thread. */
  loads: ReturnType<typeof threadLoads>;
  /** Claim the one-use session reserved for a prepared turn. */
  routines: Pick<ReturnType<typeof routineThreads>, 'take'>;
  /** Notify Server when the private child is ready for its Memory grant. */
  signal(this: void, value: TurnSignal): void;
  /** Confirm ownership before reporting a failure on private process closure. */
  isActiveTurn(this: void, turnId: string): boolean;
  /** Release active work when its private child closes unexpectedly. */
  failTurn(this: void, input: Turn): void;
}
