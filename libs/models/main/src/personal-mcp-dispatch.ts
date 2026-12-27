/** @file Prepare one personal tool delivery before the gateway enters the shared budget queue. */
import type { EventStore } from '@opencrane/event-store/jetstream';

import { credentialBroker, credentialBrokerContext } from './credential-broker.ts';
import { credentialAccessMs } from './credential-release.ts';
import type {
  PersonalCredentialDispatch, PersonalCredentialRequest,
} from './credential-release.types.ts';

/** Prepare this request's saved evidence before the shared budget queue. */
export async function preparePersonalCredential(store: EventStore, silo: string,
  dispatch: PersonalCredentialDispatch, request: PersonalCredentialRequest)
{
  const { decisionId, release, deadline, confirmAccess, sendAccess } = request;
  const context = credentialBrokerContext(release);

  /** Retain the earlier dispatch deadline when the permission window would run past it. */
  function prepareAccess()
  {
    const access = { deadline: Math.min(deadline, performance.now() + credentialAccessMs),
      checkAccess: confirmAccess };
    return Promise.resolve(access);
  }
  const delivery = { decisionId, prepareAccess, sendAccess };
  const broker = credentialBroker(store, silo, dispatch, context, delivery);
  await broker.prepare();
  return broker.send;
}
