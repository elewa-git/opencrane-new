/** @file Describe the operations the Computer bridge supplies to the active turn. */

import type { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import type { FileDeliveryOutcome } from '@opencrane/events-files/delivery';
import type { JsonObject } from '../../json/message.types.ts';
import type { RetainedCallSignal } from '../../gateway/tools/proxy.types.ts';
import type { ThreadLoadDriver } from '../threads/thread-loads.types.ts';
import type { WorkspaceFile } from '../../files/metadata/files.types.ts';
import type { BridgeReport } from '../../reports/report-journal.types.ts';
import type { GateIdentity } from '../../bridge/socket/gate-authority.types.ts';
import type { PrivateSession } from '../threads/routine-threads.types.ts';
import type { Turn } from '../input/turn-frame.types.ts';

/** Operations available to the turn runner through its bridge. */
export interface TurnDriver extends ThreadLoadDriver {
  /** Read any model access refusal already recorded for this turn. */
  modelRefusal?(turnId: string): typeof BridgeFailure.Access | undefined;
  /** Send command activity to the desktop. */
  terminalNotification?(input: Turn, event: JsonObject): void;
  /** Finish the terminal display for a turn. */
  terminalEnd?(turnId: string): void;
  /** Read the status of an approval whose request is still held. */
  retainedCall?(approvalId: string): RetainedCallSignal | undefined;
  /** Capture the current workspace state before a turn begins. */
  artifactSnapshot?(): Promise<Record<string, string>>;
  /** Compare completed work with the earlier workspace snapshot. */
  artifactList?(before: Record<string, string>): Promise<NonNullable<BridgeReport['artifacts']>>;
  /** Read a portion of a previously identified artifact. */
  readArtifact?(id: string, offset: number): Promise<Buffer>;
  /** Open an isolated session for restricted work. */
  privateSession?(): Promise<PrivateSession>;
  /** Deliver checked bytes to a workspace file. */
  file?(file: WorkspaceFile, bytes: Buffer): Promise<void | typeof FileDeliveryOutcome.KeptExisting>;
  /** Install or withdraw turn access for the selected conversation and thread. */
  grant(thread: string, conversation: string, token: string, expiresAt: number,
    turnId: string): Promise<void>;
  /** Read the credential used to authenticate the current connection. */
  credential(): {
    /** Time in milliseconds when the current credential expires. */
    expiresAt: number;
    /** Verified computer identity used for transfers of control. */
    gateIdentity?: GateIdentity | undefined
  } &
    ({
      /** Raw credential when the driver holds it directly. */
      value: string
    } | {
      /** Expected digest when the driver stores only a credential hash. */
      digest: string
    });
  /** Record successful authentication of the bridge client. */
  authenticated?(value: string): void;
  /** Location of the computer's durable report journal. */
  journal: string;
}
