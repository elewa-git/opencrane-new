/** @file Describe the services and connection used to deliver one conversation to its Computer. */
import type { Client } from 'minio/dist/esm/minio.mjs';
import type { WebSocket } from 'ws';

import type { AgentSession, ChatRows, Upload } from '@opencrane/conversations/bridge-input/types';
import type { TurnDelivery } from '@opencrane/conversations/tool-delivery';
import type { ArtifactPublication } from '@opencrane/files-submission/assistant-file';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/oauth';
import type { PreparePersonalOAuth } from '@opencrane/tools-credentials-selection/types';
import type { connectMcpCatalogue } from '@opencrane/projections/postgres';

import type { memoryBridge } from '../../memory/turns/bridge.ts';
import type { routineBridge } from '../../routines/delivery/routine-bridge.ts';
import type { bridgeControl } from '../bridge/bridge-control.ts';
import type { CloseCleanupCursor } from '../commands/close-cleanup.types.ts';
import type { ChatOptions } from '../options.ts';
import type { createRoutineWake } from '../routines/routine-wake.ts';

/** List the services available to the watcher and its optional features. */
export type WatchOptions = ArtifactPublication & Pick<ChatOptions, 'silo' | 'store' | 'db'> &
  Partial<Pick<ChatOptions, 'binding' | 'feed' | 'memoryDb' | 'readApprovedPersona'>> & {
    /** Read Memory keys here when Memory is enabled. */
    keyDirectory?: string;
    /** Ask this private address to start the first turn of a side conversation. */
    gatewayCommandUrl?: string;
    /** Read the files attached to a message. */
    objects?: Client;
    /** List the tool servers published in this silo. */
    catalogue?: Pick<ReturnType<typeof connectMcpCatalogue>, 'rows'>;
    /** Renew a member's sign-in before offering their tools. */
    preparePersonalOAuth?: PreparePersonalOAuth;
    /** Read the current sign-in settings for a tool service. */
    loadOAuthConfiguration?: OAuthConfigurationLoader;
    /** Give approval routes a way to ask about a waiting call. */
    installRetainedCall?: (read: NonNullable<ChatOptions['retainedCall']>) => void;
    /** Give due routines a way to wake their Computer. */
    installRoutineWake?: (wake: ReturnType<typeof createRoutineWake>) => void;
  };

/** Keep a Computer’s connection and the work already sent on that connection together. */
export type BridgeLink = {
  /** Identify this connection even if the same Computer reconnects. */
  connectionId: number;
  /** Hold back further offers when a tool call awaits a decision. */
  approvalWaiting?: boolean;
  /** Send files and work over this authenticated connection. */
  socket: WebSocket;
  /** Skip files already delivered over this connection. */
  delivered: Set<string>;
  /** Retain the existing offer when a waiting turn must be sent again. */
  sentTurns: Map<string, TurnDelivery>;
  /** Record the last time Server asked for each turn to stop. */
  sentStops: Map<string, number>;
  /** Send a file after checking whether a member has taken control. */
  deliver: (file: Upload, bytes: Buffer, controlPending?: ControlCheck) => Promise<void>;
};

/** Let the watcher send a pending change of control to this Computer. */
type ControlledLink = BridgeLink & {
  /** Send control requests over the same connection as turn delivery. */
  control: ReturnType<typeof bridgeControl>;
};

/** Use an existing connection for services that should never wake a Computer. */
type ConnectedServices = {
  /** Check waiting Memory requests. */
  memory: ReturnType<typeof memoryBridge>;
  /** Check routine delivery when the existing connection supports it. */
  routines?: ReturnType<typeof routineBridge>;
};

/** Follow the current connection for an assistant across polls and reconnects. */
export interface AssistantConnections
{
  /** Skip Computers that refused the connection. */
  refused: Set<string>;
  /** Open or reuse the link to send work or a change of control. */
  connection: (computerId: string, assistantId: string) => Promise<ControlledLink>;
  /** Compare the current link to the one used for the previous delivery. */
  connectionId: (assistantId: string) => number | undefined;
  /** Poll services on an existing link without waking the Computer. */
  connected?: (assistantId: string) => ConnectedServices | undefined;
}

/** Check whether a member has taken control before sending more work. */
export type ControlCheck = () => Promise<boolean>;

/** Obtain the socket and delivery records for the assistant on the selected Computer. */
export type Connection = (computerId: string, assistantId: string) => Promise<BridgeLink>;

/**
 * Resume the current poll using the latest Computer state and any unfinished
 * cleanup. Tests that deliver a message directly can omit the polling checks.
 */
export interface ConversationDelivery
{
  /** Skip Computers whose connection was refused. */
  refused: Set<string>;
  /** Open or reuse the connection to the Computer serving this chat. */
  connection: Connection;
  /** Retry pending work if the watcher could not read the Computer history. */
  computerHistoryUnavailable?: boolean | undefined;
  /** Check for a transfer of desktop control before releasing input. */
  checkControl?: ControlCheck | undefined;
  /** Continue cleanup after the last turn handled by the previous poll. */
  closeCursor?: CloseCleanupCursor | undefined;
}

/** Keep a waiting message with the conversation and assistant state used to prepare it. */
export interface WaitingTurn
{
  /** Identify the conversation that owns the message. */
  conversation: AgentSession;
  /** Include the saved events needed to rebuild this input. */
  rows: ChatRows;
  /** Match attachments to this conversation before sending them. */
  uploads: Upload[];
  /** Use the original event id to recognise retries. */
  message: ChatRows[number];
  /** Choose the execution mode using the saved assistant kind. */
  kind: string;
  /** Keep an accepted turn out of the retry queue. */
  started: Set<string>;
}

/** Say whether a chat still has work and when to look at it again. */
export type ConversationProgress = {
  /** Keep the chat active while a turn, file or stop is unfinished. */
  pending: boolean;
  /** Ask for another check even when no new event arrives. */
  retry: boolean;
  /** Notice when the Computer has reconnected since this delivery. */
  connectionId?: number;
  /** Continue closing a long conversation from the last checked turn. */
  cursor?: CloseCleanupCursor;
};
