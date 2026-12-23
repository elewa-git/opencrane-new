import type { ReadApprovedPersona } from '@opencrane/agents';
import type { ParticipationOptions } from '@opencrane/conversations';
import type { Query, connectMemberFeed } from '@opencrane/projections';
import type { RetainedCall } from '@opencrane/models';
import type { ProviderVerificationOptions } from '../providers/verification-options.ts';
import type { createRoutineWake } from './routine-wake.ts';

export interface ChatOptions extends ParticipationOptions {
  managedOnly?: boolean;
  planVerification?: ProviderVerificationOptions['verification'];
  readOnly?: boolean;
  readApprovedPersona?: ReadApprovedPersona;
  memoryDb?: Query;
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  dispatcherReady?: () => Promise<boolean>;
  retainedCall?: (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;
  routineWake?: ReturnType<typeof createRoutineWake>;
}
