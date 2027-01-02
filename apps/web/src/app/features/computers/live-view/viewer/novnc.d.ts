/** @file Describe the noVNC operations needed to show an authorised desktop in Web. */

declare module '@novnc/novnc/lib/rfb.js' {
  /** Let noVNC receive an authorised desktop stream through the existing browser connection. */
  export interface RawChannel {
    /** Forward a binary viewer message over the open channel. */
    send(data: ArrayBuffer | ArrayBufferView<ArrayBuffer>): void;
    /** End delivery when the dialog closes or loses access. */
    close(): void;
    /** Choose the representation that noVNC expects for binary frames. */
    binaryType: BinaryType;
    /** Report the protocol selected when the channel opened. */
    readonly protocol: string;
    /** Tell the viewer when the channel can send or receive data. */
    readonly readyState: number;
    /** Notify the viewer when the connection is ready. */
    onopen: ((event: Event) => void) | null;
    /** Pass a desktop frame to the viewer. */
    onmessage: ((event: MessageEvent<ArrayBuffer>) => void) | null;
    /** Notify the viewer that the connection failed. */
    onerror: ((event: Event) => void) | null;
    /** Report that the channel has closed. */
    onclose: ((event: CloseEvent) => void) | null;
  }
  /** Draw the remote desktop inside the authorised dialog. */
  class RFB extends EventTarget {
    /** Attach the viewer to its container and connection. */
    constructor(target: HTMLElement, socket: WebSocket | RawChannel);
    /** Prevent the viewer from sending keyboard or pointer input. */
    viewOnly: boolean;
    /** Fit the remote desktop within the available space. */
    scaleViewport: boolean;
    /** Control whether the viewer may resize the remote desktop. */
    resizeSession: boolean;
    /** Control whether a click moves keyboard focus to the viewer. */
    focusOnClick: boolean;
    /** Detach the viewer and stop receiving pictures. */
    disconnect(): void;
  }
  /** Accept both build formats used by the noVNC package. */
  const viewer: typeof RFB | { default: typeof RFB };
  export default viewer;
  export type { RFB };
}
