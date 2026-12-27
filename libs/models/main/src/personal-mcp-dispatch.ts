/** @file Prepare one personal tool delivery before the gateway enters the shared budget queue. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { forwardRemote, remoteExchange } from '@opencrane/tools-remote/exchange';
import type { RemoteObserver } from '@opencrane/tools-remote/exchange.types';

import { credentialBroker, credentialBrokerContext } from './credential-broker.ts';
import { credentialAccessMs } from './credential-release.ts';
import type {
  PersonalCredentialDispatch, PersonalCredentialRequest,
} from './credential-release.types.ts';
import type { PersonalDispatchRequest, ToolEventLog } from './mcp-dispatch.types.ts';

/** Hide the rejected credential and account details from the caller. */
export const personalUnavailable = 'Personal tool unavailable';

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

/** Let the broker release one key only after the matching request has been admitted. */
export function personalDispatch(store: ToolEventLog['store'], silo: string,
  request: PersonalDispatchRequest)
{
  const { permit, target, dispatch, body, res, deadline, network } = request;
  const release = permit.release;
  if (!target || !release)
    return undefined;
  if (!dispatch)
    throw new Error(personalUnavailable);
  const call = remoteExchange(target, permit, body, network);
  const credentialDispatch = dispatch;
  const credentialRelease = release;
  let observer: RemoteObserver | undefined;
  let sendCredential: (() => Promise<void>) | undefined;

  /** Keep the released value out of the request object and all evidence callbacks. */
  async function sendAccess(material: string)
  {
    if (!observer)
      throw new Error(personalUnavailable);
    await forwardRemote(call, res, observer, material);
  }

  /** Prepare the release evidence before entering the shared budget queue. */
  async function prepare()
  {
    const credentialRequest = {
      decisionId: permit.budget.decisionId,
      release: credentialRelease,
      deadline,
      confirmAccess: permit.confirmAccess,
      sendAccess,
    };
    sendCredential = await preparePersonalCredential(store, silo, credentialDispatch, credentialRequest);
  }

  /** Bind the outcome recorder before the broker rechecks access and releases the credential. */
  async function send(observe: RemoteObserver)
  {
    if (!sendCredential)
      throw new Error(personalUnavailable);
    observer = observe;
    await sendCredential();
  }
  return { prepare, send };
}
