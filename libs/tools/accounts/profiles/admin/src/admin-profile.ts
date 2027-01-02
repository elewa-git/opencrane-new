/**
 * @file Return saved profile metadata only after checking current administrator access.
 * Check that access even after a failed history read to keep private details out of errors.
 */
import type { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import { MemberRole } from '@opencrane/events-people-membership';
import { readActiveMember } from '@opencrane/people-access/member-authority';

import {
  type adminMetadataSchema, loadPersonalProfileMetadata, referenceSchema,
} from './connection-profile-admin-read.ts';

/** Read one member's saved profile without using their credentials or permissions. */
export async function readAdminConnectionProfile(store: EventStore, binding: Binding,
  actorId: string, raw: Partial<z.input<typeof referenceSchema>>)
{
  const reference = referenceSchema.parse(raw);
  id.parse(actorId);
  let result: z.infer<typeof adminMetadataSchema> | null = null;
  let failure: Error | undefined;
  try {
    result = await loadPersonalProfileMetadata(store, binding.silo, reference);
  } catch (cause) {
    failure = new Error('Profile history unavailable', { cause });
  }
  // Check current admin access once, including when history failed or the target is missing.
  await readActiveMember(store, binding, actorId, MemberRole.Admin);
  if (failure) {
    throw failure;
  }
  return result;
}
