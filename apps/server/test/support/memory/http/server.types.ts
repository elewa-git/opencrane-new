/** @file Describe the facts and test requests that cross the Server HTTP boundary. */

import type { MemoryIdentity } from '@opencrane/events/memory';

/** Identify the audience of a shared fact when the caller asks to forget it. */
export type SharedForgetKind = 'group' | 'personal' | 'team';

/** Keep the identifiers created for one access check together across a restart. */
export type SharedForgetTarget = Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'> & {
  groupId: string;
  url: string;
  audience: { kind: string; ownerId: string };
};

/** Select a fact without carrying its contents into the check. */
export type FactReference = { memoryId: string };

/** Identify the exact revision used as evidence for a later fact. */
export type FactDependency = FactReference & { scopeId: string; revision: number };

/** Refer to a member statement or an existing chat message. */
export type FactSource = { memberId: string; commandId: string }
  | { conversationId: string; messageId: string };

/** Supply the fields changed by a request, including deliberately invalid combinations. */
export type FactInput = {
  text?: string;
  pinned?: boolean;
  kind?: string;
  expectedRevision?: number;
  expiresAt?: string | null;
  sources?: FactSource[];
  dependsOn?: FactDependency[];
};

/** Pass only what the decryption callback reads. */
export type EncryptedFact = { ciphertext: string; keyId: string };

/** Preserve the caller’s time limit and cancellation when delaying a lock. */
export type LockOptions = { timeoutMs: number; signal?: AbortSignal };

/** Preserve the caller’s deadline when observing a maintenance query. */
export type QueryLimit = { deadline: number };

/** Identify a maintenance run in a page of results. */
export type MaintenanceReference = { runId: string };
