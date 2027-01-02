/** @file Bind a tool grant and a retained request to one active turn on the Computer. */

import type { IncomingMessage, ServerResponse } from 'node:http';

import type { JsonValue } from '../../json/message.types.ts';
import type { ToolServer } from '../../turns/input/turn-frame.types.ts';
import type { proxyRequests } from '../proxy-requests.ts';

/** Credentials and lifetime of the current turn's tool access. */
export interface ProxyGrant {
  /** Turn that received the grant. */
  turnId: string;
  /** Computer credential sent to the gateway. */
  computer: string;
  /** Short-lived permission for this turn. */
  token: string;
  /** Time in milliseconds after which the grant is unusable. */
  expires: number;
  /** Conversation bound to the grant when supplied. */
  conversation?: string;
  /** Computer expected to make the call. */
  computerId?: string;
  /** Generation allowed to use this permission. */
  generation?: number;
}

/** Match a pending approval to the original request before allowing a retry. */
type RetainedIdentity = {
  /** Approval that governs this request. */
  approvalId: string;
  /** Invocation identifier supplied by the caller. */
  callId: string;
  /** Turn that holds the permission to run the tool. */
  turnId: string;
  /** Conversation in which the tool was offered. */
  conversationId: string;
  /** Computer that retained the original request. */
  computerId: string;
  /** Refuse to reuse an approval after this Computer generation ends. */
  generation: number;
  /** Tool server selected by the caller. */
  serverId: string;
  /** Connection authorised to reach the selected server. */
  connectionId: string;
  /** Exact tool name approved for this invocation. */
  toolName: string;
};

/** Keep retry data inside the Computer while its original client remains connected. */
export interface RetainedRequest extends RetainedIdentity {
  /** Resend the original bytes without changing number text or metadata. */
  raw: Buffer;
  /** Codex thread whose active grant must still match when the call resumes. */
  thread: string;
}

/** Give the bridge the approval identity and expiry without exposing the request bytes. */
export type RetainedCallSignal = RetainedIdentity & {
  /** Time after which the bridge must stop waiting for this request. */
  expiresAt: string;
};

/** Keep the offered servers and their expiry tied to one registered tool list. */
export interface Catalogue
{
  /** Require the original private turn when set. */
  restricted: boolean;
  /** Identify the current list for the conversation or private turn. */
  owner: string;
  /** Turn that supplied the definitions. */
  turnId: string;
  /** Refuse grants from a different conversation. */
  conversation: string;
  /** Attach the thread after discovery completes. */
  thread?: string;
  /** Tool definitions indexed by the local server key. */
  servers: Map<string, ToolServer>;
  /** Servers whose definitions the client has already requested. */
  listed: Set<string>;
  /** Release the registration if the client abandons it. */
  expiry: NodeJS.Timeout;
}

/** Identify a catalogue before or after the client chooses a thread. */
export type CatalogueBinding = Pick<Catalogue, 'conversation' | 'turnId'> & {
  /** Local address used in the MCP endpoint. */
  key: string;
  /** Discovery starts without a thread. */
  thread: string | undefined;
};

/** Check the named tool against the same server and thread on every attempt. */
export interface ToolSelection
{
  /** Catalogue that admitted the tool. */
  load: Catalogue;
  /** Server from the active catalogue. */
  server: ToolServer;
  /** Thread named by the caller. */
  thread: string;
  /** Untrusted name checked against the admitted definitions. */
  name: JsonValue | undefined;
}

/** Keep the client connection and gateway destination stable while a grant is renewed. */
export interface ToolExchange
{
  /** Original request with the admitted tool name. */
  incoming: IncomingMessage;
  /** Return the result to this caller only. */
  response: ServerResponse;
  /** Agent Gateway address configured by the Computer. */
  gateway: string;
  /** Route and tool choices bound to this thread. */
  selection: ToolSelection;
  /** JSON-RPC identifier echoed in the response. */
  id: JsonValue;
  /** Cancel the outgoing request when the controlling turn stops. */
  requests: ReturnType<typeof proxyRequests>;
}

/** Continue a call after a member has approved the exact retained request. */
export interface ApprovedAttempt
{
  /** Reference to the member’s approval sent to the gateway. */
  approvalId: string;
  /** Retain the original bytes only while the response owns the call. */
  keepFailedAttempt(): boolean;
}

/** Preserve the response owner and the permission check while a tool waits for approval. */
export interface PendingTool
{
  /** Return the decision and eventual result to the original caller. */
  exchange: ToolExchange;
  /** Exact bytes submitted for approval, including number text. */
  raw: Buffer;
  /** Check this identifier before retaining the request for a retry. */
  callId: JsonValue | undefined;
  /** End of the original turn grant, before any additional approval wait. */
  expires: number;
  /** Recheck current turn and thread access before any approved send. */
  permits: (turnId: string, thread?: string) => boolean;
}

/** A first request can wait for approval. A later attempt must carry the approved identity. */
export type ToolApproval = ApprovedAttempt | ((approvalId: string) => void);
