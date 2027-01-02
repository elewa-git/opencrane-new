/** @file Limit socket operations to browser messages understood by the Web connection store. */
import type { privateOutputClearedSchema, privateReplySchema } from '@opencrane/protocol-chat-feed';
import type { z } from 'zod';

/** A transient answer shown only to the person who started this turn. */
export type PrivateReply = z.output<typeof privateReplySchema>;

/** Keep both private replies and withdrawals out of the saved message list. */
export type PrivateFrame = PrivateReply | z.output<typeof privateOutputClearedSchema>;

/** Browser sockets deliver text or one of two binary formats, depending on binaryType. */
export type SocketMessage = MessageEvent<string | Blob | ArrayBuffer>;

/** Expose only the browser socket operations and handlers that this client needs. */
export interface SocketLike
{
  /** Send only when the browser reports an open connection. */
  readonly readyState: number;
  /** Subscribe again after a successful connection. */
  onopen: ((event: Event) => void) | null;
  /** Use the close code to distinguish access loss from an interruption. */
  onclose: ((event: CloseEvent) => void) | null;
  /** Report a failure without scheduling a duplicate retry. */
  onerror: ((event: Event) => void) | null;
  /** Read the frame only while this socket is still current. */
  onmessage: ((event: SocketMessage) => void) | null;
  /** Send the text of a checked client request. */
  send(data: string): void;
  /** Close the connection when replacing a socket or leaving the page. */
  close(code?: number, reason?: string): void;
}

/** Open a socket for the supplied URL. Tests can supply a local substitute. */
export type SocketFactory = (url: string) => SocketLike;

/** Build a same-origin address without copying the current page's path. */
export type PageLocation = Pick<Location, 'protocol' | 'host'>;

/** Track the socket separately from any conversation or account using it. */
export const ConnectionState = {
  /** No page has requested a connection yet. */
  Idle: 'idle',
  /** The socket is waiting for its opening handshake. */
  Connecting: 'connecting',
  /** Requests can now be sent to the server. */
  Open: 'open',
  /** The connection was interrupted and a retry is pending or in progress. */
  Reconnecting: 'reconnecting',
  /** A deliberate disconnect or access refusal ended automatic retries. */
  Closed: 'closed',
} as const;

/** Keep the service and each page on the same connection states. */
export type ConnectionState = typeof ConnectionState[keyof typeof ConnectionState];
