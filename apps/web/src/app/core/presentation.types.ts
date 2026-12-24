/** @file Keep the notice types used by screens and stores independent of any one component. */

import type { SharedStateKind } from '@opencrane/protocol';

/** Describe a browser notice without changing the status saved by Server. */
export type PresentationState = SharedStateKind | 'applying' | 'confirmed' | 'paused'
  | 'blocked' | 'refused' | 'removed' | 'waiting' | 'scheduled' | 'expired';
