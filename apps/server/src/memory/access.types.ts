import type { ParticipationOptions } from '@opencrane/conversations';
import type { MemoryIdentity } from '@opencrane/events';
import type { GroupOptions } from '@opencrane/people';
import type { Db } from '@opencrane/projections';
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
