import type { StoredEvent } from '@opencrane/event-store/contract';
import type { memoryRights } from '@opencrane/models/memory-context';
import type { AgentChange, WriteAuthority } from '@opencrane/memory-change-access/change-authority.types';

type MemoryRights = Awaited<ReturnType<typeof memoryRights>>;
type CheckedRights = Awaited<ReturnType<MemoryRights['confirm']>>;
type AuthorityResult = Awaited<ReturnType<WriteAuthority>>;

/** A full check can return the current rights or refuse by throwing. */
export type AgentWrite = Pick<AgentChange, 'conversation' | 'turn' | 'requestId'> & {
  deadline: number;
  confirm: () => Promise<void | CheckedRights>;
  checkAccess: () => Promise<AuthorityResult | CheckedRights>;
  scopeRows?: StoredEvent[];
};
