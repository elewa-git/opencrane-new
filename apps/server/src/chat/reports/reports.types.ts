/** @file Describe the authenticated Computer, its report queue and its Server dependencies. */
import type { WebSocket } from 'ws';

import type { ChatFacts } from '@opencrane/conversations/chat-summary/types';
import type { ComputerFrame } from '@opencrane/conversations-frames/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ArtifactPublication } from '@opencrane/files-submission/assistant-file';

import type { memoryBridge } from '../../memory/turns/bridge.ts';
import type { routineBridge } from '../../routines/delivery/routine-bridge.ts';
import type { bridgeRetainedCalls } from '../approvals/bridge-retained-call.ts';
import type { bridgeControl } from '../bridge/bridge-control.ts';
import type { ChatOptions } from '../options.ts';
import type { privateOutput } from '../live/private-output.ts';
import type { recallBridge } from '../recall-bridge.ts';
import type { pendingRoutineStarts } from '../routines/routine-start.ts';

/** Keep the handlers for one Computer connection together while acknowledging reports. */
export interface ReportDelivery
{
  /** Find the pending start that must receive this acknowledgement. */
  starts: ReturnType<typeof pendingRoutineStarts>;
  /** Match a recall reply to its original request. */
  recall: ReturnType<typeof recallBridge>;
  /** Release private output only after recording the report. */
  output: ReturnType<typeof privateOutput>;
  /** Route saved Memory requests to this Computer's handler. */
  memory: ReturnType<typeof memoryBridge>;
  /** Match a saved routine start to its authorised turn. */
  routines: ReturnType<typeof routineBridge>;
  /** Keep a waiting tool call available while approval is pending. */
  retained: ReturnType<typeof bridgeRetainedCalls>;
}

/** Distinguish a newly saved Computer report from a replay of an earlier one. */
export const ReportResult = {
  /** Release live output and notify waiting work after a successful write. */
  Recorded: 'recorded',
  /** Resume acknowledgement without starting a second turn or notifying the worker twice. */
  Duplicate: 'duplicate',
} as const;

/** State whether handling the batch wrote at least one new report. */
export type ReportResult = typeof ReportResult[keyof typeof ReportResult];

/** Give each socket access to its silo and only the services available for this connection. */
export type BridgeOptions = ArtifactPublication & Pick<ChatOptions, 'silo' | 'store'> &
  Partial<Pick<ChatOptions, 'binding' | 'db' | 'feed' | 'memoryDb'>> & {
    /** Read Memory keys here when Memory is enabled. */
    keyDirectory?: string;
    /** Ask this private address to start the first turn of a side conversation. */
    gatewayCommandUrl?: string;
  } &
  Pick<Parameters<typeof bridgeControl>[0], 'stopExecution'>;

/** Identify the Computer and the pass used to reach it. */
export type BridgeInput = {
  /** Reach the Computer through the private Kubernetes proxy. */
  url: string;
  /** Connect only to the Computer named in the pass. */
  computerId: string;
  /** Keep the connection with the assistant that owns the Computer. */
  assistantId: string;
  /** Present the short-lived pass installed on the Computer. */
  bearer: string;
  /** Refuse a Computer that has been replaced since the pass was issued. */
  generation?: number;
};

/** Bound a wake by its deadline and by cancellation. */
export type WakeControl = {
  /** End the wake when its caller no longer needs it. */
  signal: AbortSignal;
  /** Stop at this time on the process clock. */
  deadline: number;
};

/** Accumulate compatible report frames until the first write starts. */
export type ReportBatch = {
  /** Keep the report bodies in the order the Computer sent them. */
  values: ComputerFrame[];
  /** Acknowledge every original journal entry once the batch is saved. */
  sequences: number[];
  /** Limit the text that can be combined in this batch. */
  textLength: number;
  /** Track how much space the pending batch uses. */
  bytes: number;
  /** Prevent a frame joining a batch while Server writes it. */
  started: boolean;
};

/** Save each conversation’s batches in order and limit pending work on this connection. */
export type ReportQueue = {
  /** Wait for the last scheduled write before starting the next one. */
  pending: Promise<void>;
  /** Count the reports pending on this queue. */
  count: number;
  /** Track all pending frame bytes. */
  bytes: number;
  /** Reuse the tail batch for the next compatible report. */
  last?: ReportBatch;
};

/** Identify the authenticated computer and the file service available on this connection. */
export type ReportContext = ArtifactPublication & {
  /** Use only the silo on the authenticated connection. */
  silo: string;
  /** Check the Computer that submitted this report. */
  computerId: string;
  /** Identify the assistant assigned to this Computer. */
  assistantId: string;
};

/** Keep the original permission checks together until the private reply can be sent. */
export interface PrivateReplyCheck
{
  /** Track the access streams that approved delivery to this subscriber. */
  watched: Set<string>;
  /** Include the history of each Memory scope used in the reply. */
  scopes: Map<string, StoredEvent[]>;
  /** Keep the original authority deadline for both checks. */
  deadline: number;
}

/** Associate a report's files with the checked chat and member who requested them. */
export interface ReportPublication
{
  /** Keep the original chat facts until publication requires fresh history. */
  facts: ChatFacts;
  /** Publish files for the verified author of this turn. */
  authorId: string;
  /** Finish checking the current report before this time on the process clock. */
  deadline: number;
}

/** Tie a private output report to the Computer and history position at connection time. */
export interface PrivateReplyConnection
{
  /** Check the saved turn against the assistant and Computer on this connection. */
  computer: Pick<BridgeInput, 'computerId' | 'assistantId'>;
  /** Refuse to release pending output after the connection closes. */
  socket: WebSocket;
  /** Wait for the log position read when this Computer connected. */
  openedPosition: Promise<number>;
}
