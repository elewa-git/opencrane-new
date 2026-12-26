import type { PreparePersonalOAuth } from '@opencrane/tools-credentials-selection/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Db } from '@opencrane/projections/db';
import type { PersonalCredentialRelease as Release } from '@opencrane/events-tools-credentials/types';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/oauth';
import { credentialBroker, credentialBrokerContext } from './credential-broker.ts';

export interface PersonalCredentialDispatch {
  preparePersonalOAuth?: PreparePersonalOAuth;
  db: Pick<Db, 'lock'>;
  custody: Pick<ReturnType<typeof connectionCustody>, 'readAccessMaterial'>;
  loadConfiguration: OAuthConfigurationLoader;
}


export interface PersonalCredentialRequest {
  decisionId: string;
  release: Release;
  deadline: number;
  confirmAccess: () => Promise<void>;
  sendAccess: (material: string) => Promise<void>;
}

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
