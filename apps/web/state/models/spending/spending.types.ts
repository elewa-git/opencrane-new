import type { PendingResolution } from './effect-rules';

/** Leave the request controller and evidence private when listing unresolved decisions. */
export type PendingNotice = Readonly<Pick<PendingResolution, 'permitId' | 'noticeMessage'>>;

/** Show whether the selected call's evidence can be reviewed. */
export type DrawerReadState = 'idle' | 'reading' | 'ready' | 'failed' | 'not_found';
/** Describe the latest decision for the selected call, including an uncertain outcome. */
export type DrawerSubmitState = 'idle' | 'saving' | 'pending' | 'invalid' | 'unavailable'
  | 'held' | 'lost' | 'settled' | 'released' | 'matching' | 'already'
  | 'not_recorded' | 'changed';
