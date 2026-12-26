/** @file Describe one admitted turn and the tool permissions that arrive with it. */

import type { AssistantKind } from '@opencrane/events-agents/kinds';
import type { sharedOnly, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import type { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import type { JsonValue } from '../../json/message.types.ts';

/** Tool server offered to Codex for this turn. */
export interface ToolServer {
  /** Short name used to address the server inside Codex. */
  key: string;
  /** Registered server identity. */
  serverId: string;
  /** Approved connection to that server. */
  connectionId: string;
  /** Optional identity reported during tool discovery. */
  serverInfo?: {
    /** Name advertised by the tool server. */
    name: string;
    /** Version advertised by the tool server. */
    version: string
  };
  /** Encoded tool definitions admitted for this turn. */
  definitions: string[];
  /** Whether each tool may run immediately or must ask first. */
  modes: Record<string, typeof ToolMode.Allow | typeof ToolMode.Ask>;
}

/** One admitted assistant turn with its conversation and execution permissions. */
export interface Turn {
  /** Kind of assistant receiving the request. */
  assistantKind?: typeof AssistantKind[keyof typeof AssistantKind] | undefined;
  /** Approved identity text to include in the assistant instructions. */
  approvedPersona?: string | undefined;
  /** Whether the session must restrict access to private context. */
  executionMode: typeof TurnExecutionMode[keyof typeof TurnExecutionMode];
  /** Constraint limiting the turn to shared conversation data. */
  sharingClass?: typeof sharedOnly;
  /** Message delivered by an unattended routine. */
  messageId?: string;
  /** Routine's original conversation message. */
  rootId?: string;
  /** Routine delivery attempt authorised to start this turn. */
  senderAttemptId?: string;
  /** Prepared Codex thread when supplied. */
  threadId?: string;
  /** Unique turn identity. */
  id: string;
  /** Conversation receiving the reply. */
  conversationId: string;
  /** Assistant selected for this conversation. */
  assistantId: string;
  /** Person who requested the work when supplied. */
  requesterId?: string;
  /** Message for the assistant. */
  text: string;
  /** Short-lived permission issued for this turn. */
  token: string;
  /** Time in milliseconds when the permission expires. */
  expiresAt: number;
  /** Task used to select a model. */
  taskKind: string;
  /** Attachment details to check before reading workspace files. */
  attachments?: JsonValue | undefined;
  /** Number of attachments omitted from the input. */
  omittedAttachments: number;
  /** Available tool servers and their approved operations. */
  tools?: ToolServer[];
}

/** Turn details that determine which session settings may be used. */
export type ComputerSessionFacts = {
  /** Conversation that owns the session. */
  conversationId?: string | undefined;
  /** Requested mode for ordinary or restricted execution. */
  executionMode?: Turn['executionMode'] | undefined;
  /** Sharing rules that limit which private features are available. */
  sharingClass?: Turn['sharingClass'] | undefined;
  /** Sender attempt that distinguishes unattended routine preparation. */
  senderAttemptId?: string | undefined;
  /** Kind of assistant that will receive the instructions. */
  assistantKind?: Turn['assistantKind'];
};
