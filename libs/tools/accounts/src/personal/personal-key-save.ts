import { personalKeyCommandSchema } from '@opencrane/protocol/personal-connections';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { Db } from '@opencrane/projections/db';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';
import { saveBearerConnection } from '@opencrane/models/bearer-connections';
import { verifyBearerIdentity } from '@opencrane/models/bearer-identity';
import { requirePersonalConnectionAccess } from '@opencrane/models/connection-selection';
import { toolPolicyFromRows } from '@opencrane/models/tool-policy';

export interface PersonalKeyDependencies {
  custody: Pick<ReturnType<typeof connectionCustody>, 'stage'>;
  db: Pick<Db, 'lock'>;
  network?: RemoteNetwork;
}
export interface PersonalKeySaveInput {
  command: unknown;
  material: string;
}

/** Hold the profile lock so access cannot change before the verified key is staged. */
export function savePersonalKey(store: EventStore, binding: Binding, memberId: string,
  dependencies: PersonalKeyDependencies, input: PersonalKeySaveInput) {
  let serverId: string | undefined;
  /** Check the grant before sending the key to the reviewed identity tool. */
  async function verifyIdentity(rows: StoredEvent[], material: string) {
    const policy = toolPolicyFromRows(rows);
    if (!policy.serverId || !policy.identityTool) {
      throw new Error('Identity check unavailable');
    }
    serverId = policy.serverId;
    await requirePersonalConnectionAccess(store, binding, memberId, policy.serverId);
    const identityInput = {
      rows,
      material,
      ...(dependencies.network ? { network: dependencies.network } : {}),
    };
    return verifyBearerIdentity(identityInput);
  }
  /** Check access again before saving the reference to the staged key. */
  async function confirmAccess() {
    if (!serverId) {
      throw new Error('Connection access unavailable');
    }
    const fresh = await requirePersonalConnectionAccess(store, binding, memberId, serverId, true);
    if (!fresh) {
      throw new Error('Connection access unavailable');
    }
    return fresh;
  }
  personalKeyCommandSchema.shape.material.parse(input.material);
  const stage = dependencies.custody.stage.bind(dependencies.custody);
  const custody = { stage, verifyIdentity, confirmAccess };
  return saveBearerConnection(store, binding, memberId, custody, input.command,
    input.material, dependencies.db);
}
