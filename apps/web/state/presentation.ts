import type { SharedStateKind } from '@opencrane/protocol';

// Change labels for the screen only. Saved events and HTTP states keep their names.
export type PresentationState = SharedStateKind | 'applying' | 'confirmed' | 'paused'
  | 'blocked' | 'refused' | 'removed' | 'waiting' | 'scheduled' | 'expired';
