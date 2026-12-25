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
/** Keep approved call bytes tied to the original Computer, connection and thread. */
export interface RetainedRequest {
  raw: Buffer;
  approvalId: string;
  callId: string;
  turnId: string;
  conversationId: string;
  computerId: string;
  generation: number;
  serverId: string;
  connectionId: string;
  toolName: string;
  thread: string;
}
/** Public details of a held tool call without its original request bytes. */
export type RetainedCallSignal = Omit<RetainedRequest, 'raw' | 'thread'> & {
  /** Expiry of the held request as returned to the bridge. */
  expiresAt: string;
};
