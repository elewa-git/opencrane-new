/** @file Let Server check a member’s personal MCP account before saving the verified key. */

import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { saveBearerConnection } from '@opencrane/models/bearer-connections';
import {
  identityEvidence, reviewedIdentity,
} from '@opencrane/tools-credentials-registration/identity';
import {
  BearerIdentityRefused, unavailableIdentity,
} from '@opencrane/tools-credentials-registration/refusal';
import { requirePersonalConnectionAccess } from '@opencrane/models/connection-selection';
import { personalKeyCommandSchema } from '@opencrane/protocol/personal-connections';

import type { PersonalKeyDependencies, PersonalKeySaveInput } from './personal-key-save.types.ts';

/** Hold the profile lock during verification, staging and the final access check. */
export function savePersonalKey(
  store: EventStore,
  binding: Binding,
  memberId: string,
  dependencies: PersonalKeyDependencies,
  input: PersonalKeySaveInput,
)
{
  const { serverId, connectionId } = input.command;

  /** Ask Gateway for a subject bound to the revision that Server will use at append. */
  async function verifyIdentity(rows: StoredEvent[], material: string)
  {
    const review = reviewedIdentity(rows);
    if (!review || review.serverId !== serverId)
      throw new BearerIdentityRefused(unavailableIdentity);

    await requirePersonalConnectionAccess(store, binding, memberId, serverId);
    const request = {
      silo: binding.silo,
      memberId,
      serverId,
      connectionId,
      sequence: review.sequence,
      material,
    };
    try
    {
      const subject = await dependencies.verify(request);
      return identityEvidence(review, subject);
    }
    catch (cause)
    {
      throw new BearerIdentityRefused('Identity not verified', { cause });
    }
  }

  /** Check access again before saving the reference to the staged key. */
  async function confirmAccess()
  {
    const fresh = await requirePersonalConnectionAccess(store, binding, memberId, serverId, true);
    if (!fresh)
      throw new Error('Connection access unavailable');
    return fresh;
  }

  personalKeyCommandSchema.shape.material.parse(input.material);
  const stage = dependencies.custody.stage.bind(dependencies.custody);
  const custody = { stage, verifyIdentity, confirmAccess };
  return saveBearerConnection(
    store, binding, memberId, custody, input.command, input.material, dependencies.db,
  );
}
