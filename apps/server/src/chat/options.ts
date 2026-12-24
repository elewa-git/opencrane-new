import type { ReadApprovedPersona } from '@opencrane/agents';
import type { HistoryOptions } from '@opencrane/conversations';
import type { MemberOptions } from '@opencrane/conversations/member-session';
import type { Query } from '@opencrane/projections';
import type { ReadRetainedCall } from '@opencrane/tools-approvals';
import type { PersonalPlanVerificationOptions as ProviderVerificationOptions } from '@opencrane/models';
import type { createRoutineWake } from './routine-wake.ts';

export interface ChatOptions extends MemberOptions, HistoryOptions {
  managedOnly?: boolean;
  planVerification?: ProviderVerificationOptions['verification'];
  readOnly?: boolean;
  readApprovedPersona?: ReadApprovedPersona;
  memoryDb?: Query;
  retainedCall?: ReadRetainedCall;
  routineWake?: ReturnType<typeof createRoutineWake>;
}
