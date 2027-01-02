/** @file Keep live views and screenshots on the same raw Remote Framebuffer format. */

/** Expect this greeting on every new RFB connection. */
export const protocolVersion = 'RFB 003.008\n';

/** Limit one raw update to four MiB. */
export const maximumFrameBytes = 4 * 1024 * 1024;

/** Allow one byte per colour and one padding byte on the wire. */
export const bytesPerPixel = 4;

/** Require a bounded display name before reading the first picture. */
export const maximumNameBytes = 1024;

/** Limit the number of rectangles that may describe one desktop update. */
export const maximumRectangles = 1024;

/** Bound the size of a Kasm join or leave message before skipping it. */
export const maximumNoticeBytes = 65_536;

/** Identify the only messages accepted after the desktop handshake. */
export const DesktopMessage = {
  /** Carry a set of raw pixel rectangles. */
  Update: 0,
  /** Signal a bell without supplying any display content. */
  Bell: 2,
} as const;

/** Kasm's join and leave notices are private to the desktop session. */
const privateNotices = new Set<number>([253, 254]);

/** Keep the private session notices out of live pictures and screenshots. */
export function isNotice(type: number | undefined)
{
  return type !== undefined && privateNotices.has(type);
}

/** Messages a client can send after the three setup replies. */
export const ClientMessage = {
  /** Specify the order and colour depth of raw pixels. */
  PixelFormat: 0,
  /** Choose which pixel encodings the desktop may use. */
  SetEncodings: 2,
  /** Request the latest picture. */
  UpdateRequest: 3,
  /** Press or release a key in a session with control. */
  Key: 4,
  /** Move or click the pointer in a session with control. */
  Pointer: 5,
} as const;

/** Request only raw pixels. Give each stream its own bytes to forward. */
export function rawEncodingRequest()
{
  return Buffer.from([ClientMessage.SetEncodings, 0, 0, 1, 0, 0, 0, 0]);
}
