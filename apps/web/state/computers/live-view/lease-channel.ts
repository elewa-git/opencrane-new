/** @file Separate viewing notices from desktop frames on the same browser socket. */
import type { RawChannel } from '@novnc/novnc/lib/rfb.js';

import { viewLeaseNoticeSchema } from '@opencrane/protocol-computers-viewing';
import type { LeaseNotice } from '@opencrane/protocol-computers-viewing/types';
import { ViewLeaseStatus } from '@opencrane/protocol-computers-viewing/values';
import type { ChannelEvents, LeaseSocket, ViewerFrame } from './lease-channel.types';

/** Receive desktop frames as bytes that can be inspected and replayed without a Blob read. */
const desktopFrames: BinaryType = 'arraybuffer';
const HANDSHAKE_REPLY_BYTES = 14;
const HANDSHAKE_FRAMES = 4;

/** Reject malformed notices before they can renew access or reach the desktop viewer. */
export function parseLeaseNotice(text: string): LeaseNotice | undefined
{
  try
  {
    const notice = viewLeaseNoticeSchema.safeParse(JSON.parse(text));
    if (notice.success)
      return notice.data;
  }
  catch (failure)
  {
    if (!(failure instanceof SyntaxError))
      throw failure;
  }
  return undefined;
}

/** Forward only binary frames to noVNC, never a lease notice or an unexpected blob. */
function isDisplayFrame(event: ViewerFrame): event is MessageEvent<ArrayBuffer>
{
  return event.data instanceof ArrayBuffer;
}

/** Pass images to the active display and permission decisions to the viewing store. */
export class LeaseChannel
{
  private port: ViewerPort | undefined;
  private readonly handshake: ArrayBuffer[] = [];
  private offset = Infinity;
  private readonly socket: LeaseSocket;
  private readonly events: ChannelEvents;

  /** Connect the desktop display to the socket for this viewing attempt. */
  constructor(socket: LeaseSocket, events: ChannelEvents)
  {
    this.socket = socket;
    this.events = events;
    socket.binaryType = desktopFrames;
    socket.addEventListener('message', this.receive.bind(this));
    socket.addEventListener('open', this.opened.bind(this));
    socket.addEventListener('error', this.failed.bind(this));
    socket.addEventListener('close', this.closed.bind(this));
  }

  /** Start a replacement display only after all four handshake frames have arrived. */
  get handshakeComplete()
  {
    return this.handshake.length === HANDSHAKE_FRAMES;
  }

  /** Give each display its own connection to the existing socket. */
  attachViewer()
  {
    this.detachViewer();
    const port = new ViewerPort(this.socket, this.handshakeComplete, this.events);
    this.port = port;
    return port;
  }

  /** Let a replacement viewer start without replaying old desktop images. */
  replayHandshake()
  {
    const port = this.port;
    if (!port || !this.handshakeComplete)
      return;
    for (const data of this.handshake) {
      if (this.port !== port)
        return;
      const options = { data };
      const event = new MessageEvent<ArrayBuffer>('message', options);
      port.onmessage?.(event);
    }
  }

  /** Stop passing new images to the display when access pauses. */
  detachViewer()
  {
    const port = this.port;
    this.port = undefined;
    port?.detach();
  }

  /** Convert the server's permission deadline into local clock time. */
  localDeadline(notice: Extract<LeaseNotice, { lease: typeof ViewLeaseStatus.Valid }>)
  {
    // Keep the first measured clock difference when a notice arrives after the image.
    this.offset = Math.min(this.offset, performance.now() - notice.at);
    return notice.until + this.offset;
  }

  /** Keep access notices separate from the desktop's binary messages. */
  private receive(event: ViewerFrame)
  {
    if (typeof event.data === 'string') {
      const notice = parseLeaseNotice(event.data);
      if (!notice)
        this.events.invalid();
      else
        this.events.notice(notice);
      return;
    }
    if (!isDisplayFrame(event)) {
      this.events.invalid();
      return;
    }
    if (!this.handshakeComplete)
      this.handshake.push(event.data.slice(0));
    // A detached viewer has no image buffer where paused updates could build up.
    if (this.port?.readyState !== WebSocket.CLOSED)
      this.port?.onmessage?.(event);
  }

  /** Forward the connection event only to the current display. */
  private opened(event: Event)
  {
    this.port?.onopen?.(event);
  }
  /** Tell the current display when its socket fails. */
  private failed(event: Event)
  {
    this.port?.onerror?.(event);
  }
  /** Notify the display when Server ends the viewing session. */
  private closed(event: CloseEvent)
  {
    this.port?.onclose?.(event);
  }
}

class ViewerPort implements RawChannel
{
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<ArrayBuffer>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  private detached = false;
  private handshakeBytesSwallowed: number;
  private readonly socket: LeaseSocket;
  private readonly events: ChannelEvents;
  private closeNotified = false;
  private readonly expected = new TextEncoder().encode('RFB 003.008\n\x01\x01');

  /** Suppress the handshake replies only when resuming a paused display. */
  constructor(
    socket: LeaseSocket, replay: boolean,
    events: ChannelEvents,
  )
  {
    this.socket = socket;
    this.events = events;
    this.handshakeBytesSwallowed = replay ? 0 : HANDSHAKE_REPLY_BYTES;
  }

  /** Report how the shared socket delivers desktop frames. */
  get binaryType()
  {
    return this.socket.binaryType;
  }
  /** Apply the format requested by the desktop viewer to the socket. */
  set binaryType(value: BinaryType)
  {
    this.socket.binaryType = value;
  }
  /** Keep the protocol negotiated by Server available to the viewer. */
  get protocol()
  {
    return this.socket.protocol;
  }
  /** Treat a detached display as closed while the session continues. */
  get readyState()
  {
    return this.detached ? WebSocket.CLOSED : this.socket.readyState;
  }

  /** Skip only the expected handshake replies when restoring a paused viewer. */
  send(data: ArrayBuffer | ArrayBufferView<ArrayBuffer>)
  {
    if (this.detached)
      return;
    if (this.handshakeBytesSwallowed === HANDSHAKE_REPLY_BYTES) {
      this.socket.send(data);
      return;
    }
    let bytes: Uint8Array<ArrayBuffer>;
    if (data instanceof ArrayBuffer)
      bytes = new Uint8Array(data);
    else
      bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    let consumed = 0;
    while (consumed < bytes.length && this.handshakeBytesSwallowed < HANDSHAKE_REPLY_BYTES) {
      const expectedIndex = this.handshakeBytesSwallowed;
      if (bytes[consumed] !== this.expected[expectedIndex]) {
        this.events.invalid();
        return;
      }
      consumed++;
      this.handshakeBytesSwallowed++;
    }
    if (consumed < bytes.length)
      this.socket.send(bytes.subarray(consumed));
  }

  /** Stop forwarding images as soon as noVNC closes the display. */
  close()
  {
    // noVNC starts this timer after close() returns. The component then calls
    // detachViewer(), and its close event clears the timer straight away.
    this.detached = true;
  }

  /** Notify noVNC once so it can clear its pending close timer. */
  detach()
  {
    if (this.closeNotified)
      return;
    this.detached = true;
    this.closeNotified = true;
    const options = { code: 1000, reason: ViewLeaseStatus.Paused, wasClean: true };
    const event = new CloseEvent('close', options);
    this.onclose?.(event);
  }
}
