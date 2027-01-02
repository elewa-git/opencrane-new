/** @file Describe what the desktop viewer sends, receives and reports on its socket. */
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';

/** A viewing socket sends text notices or image data. Reject unexpected blobs. */
export type ViewerFrame = MessageEvent<string | ArrayBuffer | Blob>;

/** Keep the desktop connection limited to the socket operations used by the read-only client. */
export type LeaseSocket = Pick<WebSocket,
  'protocol' | 'binaryType' | 'readyState' | 'send' | 'addEventListener'>;

/** Drop the connection if the current notice cannot establish the viewing permission. */
export interface ChannelEvents
{
  /** Pass on a checked notice that extends or pauses permission to view. */
  notice(notice: LeaseNotice): void;
  /** Report a notice that failed its checks, so the viewer can disconnect. */
  invalid(): void;
}
