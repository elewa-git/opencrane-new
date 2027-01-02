/** @file Describe the services that chat requests share with the running computer connections. */
import type { ReadApprovedPersona } from '@opencrane/agents-personal-onboarding/options';
import type { HistoryOptions } from '@opencrane/conversations-history-public/types';
import type { MemberOptions } from '@opencrane/conversations-participation/member-session';
import type { Query } from '@opencrane/projections/db';
import type { ReadRetainedCall } from '@opencrane/tools-approvals/types';
import type { PersonalModelSettings } from '@opencrane/conversations-sessions-personal/types';
import type { createRoutineWake } from './routines/routine-wake.ts';

/** Supply chat access, history and model settings, plus the features this installation has. */
export interface ChatOptions extends MemberOptions, HistoryOptions, PersonalModelSettings {
  /** Refuse chat setup while a restored installation is being checked. */
  readOnly?: boolean;
  /** Give a personal assistant only the persona its member approved. */
  readApprovedPersona?: ReadApprovedPersona;
  /** Read Memory from its own tables when the installation has Memory keys. */
  memoryDb?: Query;
  /** Ask a connected computer whether it still holds a call that awaits approval. */
  retainedCall?: ReadRetainedCall;
  /** Wake a paused computer when one of its routines is due. */
  routineWake?: ReturnType<typeof createRoutineWake>;
}
