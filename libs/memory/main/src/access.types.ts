/** @file Define whose facts a caller can request and how to check access. */
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import type { MemoryIssuer } from '@opencrane/memory-tools/issuer.types';
import type { GroupOptions, ParticipationOptions } from '@opencrane/people-groups/options';
import type { Db } from '@opencrane/projections/db';

import type { ScopePurpose } from './permissions.ts';

/** Limit each access check to one of the supported reasons for requesting permission. */
export type AccessPurpose = (typeof ScopePurpose)[keyof typeof ScopePurpose];

/** Identify the last event applied to a group or assistant projection. */
export type ScopeCheckpoint = {
  /** Name the projection that supplies the owners to look up. */
  name: string;
  /** Read later events from the position just after this one. */
  sequence: string;
};

/** Identify an owner to compare with a requested scope id before checking access. */
export type ScopeCandidate = {
  /** Select the rule used to match this owner's scope. */
  kind: Scope['scopeKind'];
  /** Identify the group or assistant that owns this collection. */
  id: string;
};

/** Request only the right required to forget a saved fact. */
export type ForgetAccess = {
  /** Permit removal only when the access check granted this right. */
  canForget: boolean;
};

/** Check the source conversation with the same saved membership used by chat. */
export type MemoryOptions = GroupOptions & {
  /** Check the silo’s Memory keys here before reading or saving personal facts. */
  keyDirectory?: string;
  /** Read projection checkpoints here when the fact query uses a separate database. */
  scopeDb?: GroupOptions['db'];
  /** Reject signed tool calls prepared for a different Server process. */
  dispatchGeneration?: string;
  /** Read saved facts and use the database lock when coordinating writes. */
  db: GroupOptions['db'] & Partial<Pick<Db, 'lock'>>;
  /** Check current participation before returning a source message. */
  chat?: ParticipationOptions;
  /** Verify the token issuer and signature before admitting a tool request. */
  identity?: MemoryIssuer;
};

/** A scope identifies whose facts are being read or changed. */
export type Scope = Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>;
