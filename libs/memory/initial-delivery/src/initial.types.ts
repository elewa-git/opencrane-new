/** @file Describe one preview, its saved references and the checks before private delivery. */

import type { z } from 'zod';

import type { AuthorityPermissions } from '@opencrane/authz-checks/models/authority-permissions';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import type { Scope } from '@opencrane/memory/access/types';
import type { memorySnapshot } from '@opencrane/memory-history';
import type { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';

/** Cache only reads. Including a stream and confirming access must always run. */
type PermissionRead =
  | AuthorityPermissions['check']
  | AuthorityPermissions['actsFor']
  | AuthorityPermissions['conversation']
  | AuthorityPermissions['use'];

/** Keep the exact argument list for one permission lookup during this request. */
export type PermissionArguments = Parameters<PermissionRead>;

/** Carry a checked event from preparation to the conversation append. */
type ContextRecord = z.infer<typeof memoryContextRecordedEventSchema>;

/** Keep the original revisions and key directory available for the final access check. */
export type InitialSelection = {
  /** Limit delivery to the collection checked for this member. */
  scope: Scope;
  /** Refuse a different revision or projection generation at release. */
  snapshot: Awaited<ReturnType<typeof memorySnapshot>>;
  /** Require this exact receipt before handing text to the consumer. */
  loaded: ContextRecord;
  /** Reject a replacement key directory even when its contents look valid. */
  keyDirectoryId: string;
  /** Match the original requester, thread, Computer and turn. */
  binding: ThreadIdentity;
};

/** Keep the receipt and its required predecessor together for a single append. */
export type InitialRecord = {
  /** Save either the prepared input or the revisions actually supplied. */
  event: ContextRecord;
  /** Loading requires this exact preparation. Preparing has no predecessor. */
  preparedId?: string;
};

/** Check for losses of access between the two reads of the event store position. */
export type ReleaseCheckpoint = {
  /** Watch only the permission streams read for this delivery. */
  accessSubjects: Set<string>;
  /** Add later changes to the checked history before testing each revision. */
  scopeRows: StoredEvent[];
  /** Read changes after this event store position. */
  from: number;
  /** Stop at the original access deadline. */
  deadline: number;
};

/** Use the same facts and expiry cut-off for preferences and pinned facts in a scope. */
export type PreviewSnapshot = {
  /** Require the original read model generation and position. */
  state: InitialSelection['snapshot'];
  /** Omit facts that had expired by this time. */
  asOf: string;
  /** Check every supporting fact before opening the saved text. */
  references: ReturnType<typeof memoryReferences>;
};

/** Check the columns PostgreSQL returns before using a preview candidate. */
export type CandidateRow = {
  /** Identify the fact within the selected collection. */
  memory_id: string;
  /** PostgreSQL may return a large integer as decimal text. */
  revision: string | number;
  /** Read the category before applying the preference ordering. */
  kind: string;
  /** Open the encrypted text only after checking all supporting facts. */
  ciphertext: string;
  /** Identify the key that encrypted this revision. */
  key_id: string;
  /** Recheck the expiry time after reading the text. */
  expires_at: string | null;
};

/** Give Server the checked block only during the first permitted release. */
export type InitialConsumer = (block: string) => void | Promise<void>;
