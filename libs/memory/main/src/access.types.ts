/** @file Define whose facts a caller can request and how to check access. */
import type { MemoryIdentity } from '@opencrane/events/memory';
import type { GroupOptions, ParticipationOptions } from '@opencrane/people/group-options';
import type { Db } from '@opencrane/projections/db';
import type { JSONWebKeySet } from 'jose';

/** Check the source conversation with the same saved membership used by chat. */
export type MemoryOptions = GroupOptions & {
  keyDirectory?: string;
  scopeDb?: GroupOptions['db'];
  dispatchGeneration?: string;
  db: GroupOptions['db'] & Partial<Pick<Db, 'lock'>>;
  chat?: ParticipationOptions;
  identity?: { jwks: JSONWebKeySet; issuer: string };
};

/** A scope identifies whose facts are being read or changed. */
export type Scope = Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>;
