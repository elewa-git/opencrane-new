import type { RFB } from '@novnc/novnc/lib/rfb.js';

/** Load the browser viewer after Server admits the current conversation. */
export type ViewerConstructor = typeof RFB;
export type ViewerLoader = () => Promise<ViewerConstructor>;

/** Each value doubles as the status label announced by the viewing dialog. */
export const ViewerState = {
  Connecting: 'Connecting',
  Viewing: 'Viewing',
  Paused: 'Paused',
  Disconnected: 'Disconnected',
  Unavailable: 'Unavailable',
  Failed: 'Failed',
  AccessChanged: 'Access changed',
} as const;

export type ViewerState = typeof ViewerState[keyof typeof ViewerState];
