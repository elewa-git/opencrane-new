/** @file Carry the checked requester, fact and access deadline through a single Memory change. */

import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { memoryValueEventSchema } from '@opencrane/events-memory-records';
import type { Scope } from '@opencrane/memory/access/types';
import type {
  AgentChange, WriteAuthority,
} from '@opencrane/memory-change-access/change-authority.types';
import type { commandHistory } from '@opencrane/memory-command-recovery/command-history';
import type { PrincipalKind } from '@opencrane/memory-command-recovery/command-history.types';
import type { commandJournal } from '@opencrane/memory-command-recovery/journal';
import type { memoryRights } from '@opencrane/models-decisions-memory/context';
import type {
  MemoryAgentCorrectionCommand, MemoryCorrectionCommand,
} from '@opencrane/protocol-memory-changes/types';

type MemoryRights = Awaited<ReturnType<typeof memoryRights>>;
type CheckedRights = Awaited<ReturnType<MemoryRights['confirm']>>;
type AuthorityResult = Awaited<ReturnType<WriteAuthority>>;

/** A full check can return the current rights or refuse by throwing. */
export type AgentWrite = Pick<AgentChange, 'conversation' | 'turn' | 'requestId'> & {
  /** Complete the save before this time on the caller’s monotonic clock. */
  deadline: number;
  /** Check the approved turn and its loaded facts before saving. */
  confirm: () => Promise<void | CheckedRights>;
  /** Refuse if permission changes while the store prepares the event. */
  checkAccess: () => Promise<AuthorityResult | CheckedRights>;
  /** Reuse the original history while checking for a competing save. */
  scopeRows?: StoredEvent[];
};

/** Identify the owner shown on the change receipt without revealing the saved text. */
export type ChangeAudience = {
  /** Identify a person or a group on whose behalf this fact was saved. */
  kind: string;
  /** Identify that person or group within the current silo. */
  ownerId: string;
};

/** Give each command one identity throughout recovery and any wait for a lock. */
type CommandOwner = {
  /** Check the permissions of this member even when their assistant acts. */
  requester: string;
  /** Limit all reads and writes to this collection. */
  scope: Scope;
  /** Match only the original command when returning a receipt. */
  reference: string;
  /** Distinguish a human command from an agent command with the same id. */
  principalKind: PrincipalKind;
};

/** Keep the same rights and audience from the permission check to the final append. */
export type SaveAttempt = CommandOwner & {
  /** Recheck the streams that could change permission before appending. */
  fresh: Awaited<ReturnType<typeof authorityFence>>;
  /** Return the collection owner with the saved revision. */
  audience: ChangeAudience;
  /** Recheck the originating turn when an assistant requests the save. */
  agent: AgentWrite | undefined;
};

/** Keep a correction or removal bound to its initial access check after waiting for a lock. */
export type ChangeAttempt = CommandOwner & {
  /** Check the original permission and deadline again before appending. */
  fresh: WriteAuthority;
  /** Keep the signed tool request for changes initiated by the assistant. */
  agent: AgentChange | undefined;
};

/** Match a deletion to the selected fact and the audience entitled to its receipt. */
export type ForgetAttempt = ChangeAttempt & {
  /** Hide only the selected fact. */
  memoryId: string;
  /** Return the collection owner with the accepted deletion. */
  audience: ChangeAudience;
};

/** Match a retry to the input, target and loaded dependencies of the first correction. */
export type ExpectedCorrection = {
  /** Compare the replacement with this command while the revision is still available. */
  input: MemoryCorrectionCommand;
  /** Refuse an existing receipt for any other fact. */
  memoryId: string;
  /** Check each supplied dependency in the order used for the correction. */
  dependsOn?: MemoryAgentCorrectionCommand['dependsOn'];
};

/** Capture matching history and any original receipt before acquiring the lock. */
export type ChangeHistory = Awaited<ReturnType<typeof commandHistory>>;

type FactData = ReturnType<typeof memoryValueEventSchema.parse>['data'];

/** Require an explicit revision before accepting a correction. */
export type VersionedFact = Extract<FactData, {
  /** Exclude earlier records that lack an explicit revision. */
  schemaVersion: 1;
}>;

/** Record the input revision and the history rechecked before publishing its replacement. */
export type CorrectionHistory = {
  /** Keep the original metadata and the dependencies of the replacement. */
  previous: VersionedFact;
  /** Confirm access to the proposed replacement against these events. */
  rows: StoredEvent[];
};

/** Preserve the exact command and its last known append stage during recovery. */
export type JournalEntry = NonNullable<ReturnType<ReturnType<typeof commandJournal>['read']>>;

/** Limit the final history read while a command holds the database lock. */
export const commandHistoryMs = 100;

/** Limit the wait for a save, correction or recovery lock. */
export const commandLockMs = 100;

/** Explain why a save or correction cannot prepare the new protected revision. */
export const custodyUnavailable = 'Memory custody unavailable';
