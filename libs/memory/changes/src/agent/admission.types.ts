import type { StoredEvent } from '@opencrane/event-store/contract';
import type { personalMemoryReadiness } from '@opencrane/isolation/workloads/package-readiness';
import type { readRecallContext } from '@opencrane/memory-recall/delivery';
import type { memoryRights } from '@opencrane/models/memory-context';
import type { parseMemoryRequest } from '@opencrane/models/mcp';
import type { prepareLoadedMemory } from '@opencrane/models/loaded-memory';

export type Evidence = Awaited<ReturnType<typeof readRecallContext>>;
export type Reference = NonNullable<Evidence['chat']['memoryContext']>['references'][number];

export type Input = ReturnType<typeof parseMemoryRequest>['input'];
export type RememberInput = Extract<NonNullable<Input>, { operation: 'remember' }>;

/** Reuse the check for the original grants and their deadline at every confirmation. */
type Rights = Awaited<ReturnType<typeof memoryRights>>;
export type ConfirmRights = Rights['confirm'];
export type RememberLineageAccess = {
  confirmRights: ConfirmRights;
  deadline: number;
};

/** Keep the original scope history and deadline with the grants for this change. */
export type AgentChangeAdmission = {
  evidence: Evidence;
  confirmRights: ConfirmRights;
  deadline: number;
  preparedRows: StoredEvent[] | undefined;
};

/** Keep the saved turn and the private keys with the access decision that admitted it. */
export type RememberAdmission = {
  evidence: Evidence;
  rights: Rights;
  deadline: number;
  readiness: Awaited<ReturnType<typeof personalMemoryReadiness>> | undefined;
  memory: Awaited<ReturnType<typeof prepareLoadedMemory>> | undefined;
  rows: StoredEvent[] | undefined;
};
