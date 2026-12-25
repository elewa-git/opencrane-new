/** @file Bind a tool grant and a retained request to one active turn on the Computer. */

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
interface RetainedIdentity {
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
}

/** Keep retry data inside the Computer while its original client remains connected. */
export interface RetainedRequest extends RetainedIdentity {
  /** Resend the original bytes without changing number text or metadata. */
  raw: Buffer;
  /** Codex thread whose active grant must still match when the call resumes. */
  thread: string;
}

/** Give the bridge the approval identity and expiry without exposing the request bytes. */
export interface RetainedCallSignal extends RetainedIdentity {
  /** Time after which the bridge must stop waiting for this request. */
  expiresAt: string;
}
