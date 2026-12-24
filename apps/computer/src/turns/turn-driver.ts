import { computerSessionConfiguration } from '../codex/codex-config.ts';
import type { ThreadLoadDriver } from './threads/thread-loads.ts';
import type { WorkspaceFile } from '../files/files.ts';
import type { BridgeReport } from '../reports/report-journal.ts';
import type { GateIdentity } from '../bridge/bridge-gate-authority.ts';
import type { PrivateSession } from './threads/routine-threads.ts';
import type { Turn } from './input/turn-frame.ts';

export interface TurnDriver extends ThreadLoadDriver {
  modelRefusal?(turnId: string): 'model_access_refused' | undefined;
  terminalNotification?(input: Turn, event: Record<string, unknown>): void;
  terminalEnd?(turnId: string): void;
  retainedCall?(approvalId: string): import('../gateway/mcp-proxy.ts').RetainedCallSignal | undefined;
  artifactSnapshot?(): Promise<Record<string, string>>;
  artifactList?(before: Record<string, string>): Promise<NonNullable<BridgeReport['artifacts']>>;
  readArtifact?(id: string, offset: number): Promise<Buffer>;
  privateSession?(): Promise<PrivateSession>;
  file?(file: WorkspaceFile, bytes: Buffer): Promise<void | 'kept_existing'>;
  grant(thread: string, conversation: string, token: string, expiresAt: number,
    turnId: string): Promise<void>;
  credential(): { expiresAt: number; gateIdentity?: GateIdentity | undefined } &
    ({ value: string } | { digest: string });
  authenticated?(value: string): void;
  journal: string;
}

export function notifyTerminal(driver: TurnDriver, input: Turn,
  event: Record<string, unknown>): void {
  // Keep restricted turns out of the shared display because their local tools are disabled.
  if (computerSessionConfiguration(input).localTools) {
    driver.terminalNotification?.(input, event);
  }
}
