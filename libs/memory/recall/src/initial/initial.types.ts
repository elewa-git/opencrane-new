import type { z } from 'zod';

import type { AuthorityPermissions } from '@opencrane/authz';
import type { memoryContextRecordedEventSchema } from '@opencrane/events';
import type { Scope } from '@opencrane/memory';
import type { memorySnapshot } from '@opencrane/memory-history';
import type { MemoryContext } from '@opencrane/memory/tool-context';

/** Cache only reads. Including a stream and confirming access must always run. */
type PermissionRead = AuthorityPermissions['check' | 'actsFor' | 'conversation' | 'use'];
export type PermissionArguments = Parameters<PermissionRead>;

/** Tie the initial input to one requester, computer generation and turn. */
export type InitialIdentity = Pick<MemoryContext,
  'silo' | 'requester' | 'assistant' | 'computer' | 'generation' | 'conversation' | 'turn' | 'thread'
>;

export type ContextRecord = z.infer<typeof memoryContextRecordedEventSchema>;

/** Keep the original revisions and key directory available for the final access check. */
export type InitialSelection = {
  scope: Scope;
  snapshot: Awaited<ReturnType<typeof memorySnapshot>>;
  loaded: ContextRecord;
  keyDirectoryId: string;
  binding: InitialIdentity;
};
