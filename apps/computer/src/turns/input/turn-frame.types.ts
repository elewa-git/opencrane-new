/** @file Describe one admitted turn and the tool permissions that arrive with it. */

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
  modes: Record<string, 'allow' | 'ask'>;
}

/** One admitted assistant turn with its conversation and execution permissions. */
export interface Turn {
  /** Kind of assistant receiving the request. */
  assistantKind?: 'personal' | 'team' | undefined;
  /** Approved identity text to include in the assistant instructions. */
  approvedPersona?: string | undefined;
  /** Whether the session must restrict access to private context. */
  executionMode: 'restricted' | 'memory_free';
  /** Constraint limiting the turn to shared conversation data. */
  sharingClass?: 'shared_only';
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
  attachments?: unknown;
  /** Number of attachments omitted from the input. */
  omittedAttachments: number;
  /** Available tool servers and their approved operations. */
  tools?: ToolServer[];
}
