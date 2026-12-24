/** @file Describe the services a Computer bridge supplies to a running turn. */

import { computerSessionConfiguration } from '../codex/codex-config.ts';
import type { RetainedCallSignal } from '../gateway/mcp-proxy.ts';
import type { ThreadLoadDriver } from './threads/thread-loads.ts';
import type { WorkspaceFile } from '../files/metadata/files.types.ts';
import type { BridgeReport } from '../reports/report-journal.ts';
import type { GateIdentity } from '../bridge/bridge-gate-authority.ts';
import type { PrivateSession } from './threads/routine-threads.ts';
import type { Turn } from './input/turn-frame.ts';

/** Operations available to the turn runner through its bridge. */
export interface TurnDriver extends ThreadLoadDriver {
  /** Read any model access refusal already recorded for this turn. */
  modelRefusal?(turnId: string): 'model_access_refused' | undefined;
  /** Send command activity to the desktop. */
  terminalNotification?(input: Turn, event: Record<string, unknown>): void;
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
  file?(file: WorkspaceFile, bytes: Buffer): Promise<void | 'kept_existing'>;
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

/** Show local tool activity only for sessions that allow it. */
export function notifyTerminal(driver: TurnDriver, input: Turn,
  event: Record<string, unknown>): void {
  // Keep restricted turns out of the shared display because their local tools are disabled.
  if (computerSessionConfiguration(input).localTools) {
    driver.terminalNotification?.(input, event);
  }
}
