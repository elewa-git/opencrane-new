import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';

/** A viewing socket sends text notices or image data. Reject unexpected blobs. */
export type ViewerFrame = MessageEvent<string | ArrayBuffer | Blob>;

/** Keep the desktop connection limited to the socket operations used by the read-only client. */
export type LeaseSocket = Pick<WebSocket,
  'protocol' | 'binaryType' | 'readyState' | 'send' | 'addEventListener'>;

/** Drop the connection if the current notice cannot establish the viewing permission. */
export interface ChannelEvents
{
  notice(notice: LeaseNotice): void;
  invalid(): void;
}
