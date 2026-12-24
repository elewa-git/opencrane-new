/** @file Relate each persona command to the screen shown while its result is pending. */
/** Choose which actions the member can take on the current revision. */
export type ReviewState = 'loading' | 'generating' | 'generation_unknown' | 'ready'
  | 'absent' | 'stale' | 'saving' | 'unknown'
  | 'unavailable' | 'signed_out' | 'refused' | 'approved' | 'editing' | 'edit_conflict'
  | 'edit_saving' | 'edit_unknown' | 'restart_review' | 'restarting'
  | 'restart_unknown' | 'restarted' | 'no_assistant';

/** Remember which command to check after losing its reply. */
export type PendingKind = 'generation' | 'edit' | 'restart' | 'approve';
/** Keep each pending action on its own saving and status screens. */
export const pendingStates: Record<PendingKind, { busy: ReviewState; unknown: ReviewState }> = {
  generation: { busy: 'generating', unknown: 'generation_unknown' },
  edit: { busy: 'edit_saving', unknown: 'edit_unknown' },
  restart: { busy: 'restarting', unknown: 'restart_unknown' },
  approve: { busy: 'saving', unknown: 'unknown' },
};
