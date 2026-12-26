import type { EventStore } from '@opencrane/event-store/jetstream';

import { credentialBroker, credentialBrokerContext } from './credential-broker.ts';
import type {
  PersonalCredentialDispatch, PersonalCredentialRequest,
} from './credential-release.types.ts';

/** Prepare this request's saved evidence before the shared budget queue. */
export async function preparePersonalCredential(store: EventStore, silo: string,
  dispatch: PersonalCredentialDispatch, request: PersonalCredentialRequest) {
  const { decisionId, release, deadline, confirmAccess, sendAccess } = request;
  const context = credentialBrokerContext(release);
  function prepareAccess() {
    const access = { deadline: Math.min(deadline, performance.now() + 2000),
      checkAccess: confirmAccess };
    return Promise.resolve(access);
  }
  const broker = credentialBroker(store, dispatch.db, dispatch.custody, silo,
    decisionId, context, dispatch.loadConfiguration, prepareAccess, sendAccess);
  await broker.prepare();
  return broker.send;
}
