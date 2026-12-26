import type { z } from 'zod';

import type { AuthorityPermissions } from '@opencrane/authz/checks/authority';
import type { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import type { Scope } from '@opencrane/memory/access/types';
import type { memorySnapshot } from '@opencrane/memory-history';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';

/** Cache only reads. Including a stream and confirming access must always run. */
type PermissionRead = AuthorityPermissions['check' | 'actsFor' | 'conversation' | 'use'];
export type PermissionArguments = Parameters<PermissionRead>;

export type ContextRecord = z.infer<typeof memoryContextRecordedEventSchema>;

/** Keep the original revisions and key directory available for the final access check. */
export type InitialSelection = {
  scope: Scope;
  snapshot: Awaited<ReturnType<typeof memorySnapshot>>;
  loaded: ContextRecord;
  keyDirectoryId: string;
  binding: ThreadIdentity;
};
