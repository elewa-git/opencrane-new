import type { ReadApprovedPersona } from '@opencrane/agents';
import type { MemberOptions } from '@opencrane/conversations/member-session';
import type { Query } from '@opencrane/projections';
import type { RetainedCall } from '@opencrane/tools';
import type { PersonalPlanVerificationOptions as ProviderVerificationOptions } from '@opencrane/models';
import type { createRoutineWake } from './routine-wake.ts';

export interface ChatOptions extends MemberOptions {
  managedOnly?: boolean;
  planVerification?: ProviderVerificationOptions['verification'];
  readOnly?: boolean;
  readApprovedPersona?: ReadApprovedPersona;
  memoryDb?: Query;
  dispatcherReady?: () => Promise<boolean>;
  retainedCall?: (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;
  routineWake?: ReturnType<typeof createRoutineWake>;
}
