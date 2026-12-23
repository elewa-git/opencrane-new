import type { ParticipationOptions } from '@opencrane/conversations';
import type { Query, connectMemberFeed } from '@opencrane/projections';
import type { RetainedCall } from '@opencrane/models';
import type { ProviderOptions } from '../providers/routes.ts';
import type { createRoutineWake } from './routine-wake.ts';

export interface ChatOptions extends ParticipationOptions {
  managedOnly?: boolean;
  planVerification?: ProviderOptions['verification'];
  readOnly?: boolean;
  readApprovedPersona?: (memberId: string, assistantId: string) => Promise<string | undefined>;
  memoryDb?: Query;
  feed: Pick<Awaited<ReturnType<typeof connectMemberFeed>>, 'memberId'>;
  dispatcherReady?: () => Promise<boolean>;
  retainedCall?: (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;
  routineWake?: ReturnType<typeof createRoutineWake>;
}
