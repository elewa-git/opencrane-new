/** @file Give the remote tool adapter the approved operation and a way to record its outcome. */
import type { prepareRemote } from '@opencrane/isolation/network/remote-https';
import type { remoteEvidence } from '@opencrane/tools-dispatch/observation';

/** Identify the operation without exposing the member's account or budget to the transport. */
export interface ApprovedTool
{
  /** Match the approved tool input schema. */
  schemaDigest: string;
  /** Identify the approved operation at the destination. */
  toolName: string;
}

/** Use the destination checked by Isolation for this specific request. */
export type RemoteTarget = Awaited<ReturnType<typeof prepareRemote>>;

/** Allow one outcome for the start saved by this dispatch. */
export type RemoteObserver = (outcome: Parameters<typeof remoteEvidence>[0],
  deadline?: number) => Promise<void>;
