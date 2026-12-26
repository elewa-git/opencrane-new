import type { ReadApprovedPersona } from '@opencrane/agents-personal-onboarding/options';
import type { HistoryOptions } from '@opencrane/conversations/history-rows/types';
import type { MemberOptions } from '@opencrane/conversations/member-session';
import type { Query } from '@opencrane/projections/db';
import type { ReadRetainedCall } from '@opencrane/tools-approvals/types';
import type { PersonalModelSettings } from '@opencrane/conversations/personal-chat/types';
import type { createRoutineWake } from './routines/routine-wake.ts';

export interface ChatOptions extends MemberOptions, HistoryOptions, PersonalModelSettings {
  readOnly?: boolean;
  readApprovedPersona?: ReadApprovedPersona;
  memoryDb?: Query;
  retainedCall?: ReadRetainedCall;
  routineWake?: ReturnType<typeof createRoutineWake>;
}
