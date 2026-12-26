/** @file Describe how a turn obtains and keeps permission to use its assigned model. */

import type { BridgeGate } from '../../bridge/bridge-gate.ts';
import type { privateRecall } from '../../private/private-recall.ts';
import type { GrantRequests } from '../active/grant-requests.ts';
import type { TurnControls, TurnRunnerState } from '../active/runner.types.ts';
import type { TurnReports } from '../active/turn-reports.ts';
import type { TurnDriver } from '../driver/turn-driver.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { TurnStops } from '../stop/turn-stops.ts';

/** Keep a grant with its original turn until installation and any revocation finish. */
export interface TurnAccessControl
{
  /** Check whether a renewal still belongs to the running turn. */
  state: Pick<TurnRunnerState, 'running' | 'cancelled'>;
  /** Prevent installation after the signed transfer of Computer control. */
  gate: Pick<BridgeGate, 'closed' | 'track'>;
  /** Send a checked grant to the gateway proxy on this Computer. */
  driver: Pick<TurnDriver, 'grant'>;
  /** Recover the sequence of the start report when renewing permission. */
  reports: Pick<TurnReports, 'lastStartedReport'>;
  /** Keep renewal and initial requests on the same pending list. */
  grantRequests: Pick<GrantRequests, 'waitForGrant' | 'expireRenewal'>;
  /** Require the private session to be ready before admitting Memory tools. */
  recalls: ReadonlyMap<string, Pick<ReturnType<typeof privateRecall>, 'ready'>>;
  /** Find the thread when a turn ends during installation. */
  stops: Pick<TurnStops, 'findRunningThread'>;
  /** Release pending tool approvals on a cancelled thread. */
  approvals: TurnControls['approvals'];
  /** Check ownership again after each asynchronous operation. */
  isActiveTurn(this: void, turnId: string): boolean;
  /** Remove late access before another turn can use this thread. */
  dropAccess(this: void, threadId: string, turn: Turn): Promise<void>;
  /** Finish cleanup once a terminal turn has no outstanding installation. */
  releaseTurn(this: void, turnId: string): void;
}
