import type { privateOutputClearedSchema, privateReplySchema } from '@opencrane/protocol';
import type { z } from 'zod';

/** A transient answer shown only to the person who started this turn. */
export type PrivateReply = z.output<typeof privateReplySchema>;

/** Keep both private replies and withdrawals out of the saved message list. */
export type PrivateFrame = PrivateReply | z.output<typeof privateOutputClearedSchema>;

/** Browser sockets deliver text or one of two binary formats, depending on binaryType. */
export type SocketMessage = MessageEvent<string | Blob | ArrayBuffer>;

/** Expose only the browser socket operations and handlers that this client needs. */
export interface SocketLike {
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

/** Report whether the browser is connecting, receiving messages or waiting to retry. */
export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';
