/** @file Share the desktop connection states, notices and browser viewer contract. */

import type { RFB } from '@novnc/novnc/lib/rfb.js';
import { sharedStateKindSchema } from '@opencrane/protocol';

import type { PresentationState } from '../../../src/app/core/presentation.types';

/** Load the browser viewer after Server admits the current conversation. */
export type ViewerConstructor = typeof RFB;

/** Resolve the viewer constructor only after a connection has been authorised. */
export type ViewerLoader = () => Promise<ViewerConstructor>;

/** Each value doubles as the status label announced by the viewing dialog. */
export const ViewerState = {
  /** Wait for access and for the desktop to open. */
  Connecting: 'Connecting',
  /** Display the authorised desktop. */
  Viewing: 'Viewing',
  /** Hide the picture while waiting for renewed permission. */
  Paused: 'Paused',
  /** Stop showing a desktop whose connection has closed. */
  Disconnected: 'Disconnected',
  /** Explain when no desktop can be opened for this conversation. */
  Unavailable: 'Unavailable',
  /** Offer recovery after an interrupted connection attempt. */
  Failed: 'Failed',
  /** Stop displaying private images after a refusal. */
  AccessChanged: 'Access changed',
} as const;

/** Identify the current step in a viewing request. */
export type ViewerState = typeof ViewerState[keyof typeof ViewerState];

/** Choose a shared notice for each desktop state, including a closed connection. */
export const ViewerNotice = {
  /** Show the access check before the first image arrives. */
  [ViewerState.Connecting]: sharedStateKindSchema.enum.checking,
  /** Announce that the viewer is ready. */
  [ViewerState.Viewing]: sharedStateKindSchema.enum.ready,
  /** Keep the inactive notice when live pictures pause. */
  [ViewerState.Paused]: 'paused',
  /** Keep the inactive notice after disconnection. */
  [ViewerState.Disconnected]: 'paused',
  /** Distinguish an unavailable desktop from a failed connection. */
  [ViewerState.Unavailable]: 'refused',
  /** Offer the usual connection recovery message. */
  [ViewerState.Failed]: sharedStateKindSchema.enum.failed,
  /** Explain when the current viewer has lost permission. */
  [ViewerState.AccessChanged]: sharedStateKindSchema.enum.access_changed,
} as const satisfies Record<ViewerState, PresentationState>;
