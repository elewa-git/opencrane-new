/**
 * @file
 * Send one request on a member's own ChatGPT plan and return the checked reply.
 *
 * It renews the member's sign-in, records the request and sends it once. The caller supplies the
 * transport, so nothing is sent when none is configured.
 */
import { sha256Hex } from '@opencrane/events-digest';
import { maxRequestBodyBytes } from '@opencrane/models-decision-request';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import type { credentialStore } from '@opencrane/secrets-chatgpt';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';

import { chatGptRequestBody, requestSchema } from '@opencrane/models-requests';
import type { LocalCall, ModelRequest } from '@opencrane/models-requests/types';
import { AnswerField } from '@opencrane/models-requests/values';
import { reportFailure, requireFresh } from '@opencrane/models-chatgpt-plan/diagnostics';
import { createPlanOffers, planReference } from '@opencrane/models-chatgpt-plan';
import { responsesEndpoint } from '@opencrane/models-chatgpt-sign-in/provider';
import { GrantStatus } from '@opencrane/models-chatgpt-sign-in/types';
import type { createRenewal } from '@opencrane/models-chatgpt-sign-in/renewal';
import type {
  AdmitReply,
  ChatGptReply,
  ChatGptResponses,
  PersonalReplyInput,
  ProviderReply,
} from './responses.types.ts';
import {
  limited,
  refusalReason,
  unavailable,
  usageErrorCode,
  usageRefusal,
} from './usage-refusal.infra.ts';
import { privateReply } from './completed-reply.infra.ts';
import { checkCallIds } from './offered-calls.logic.ts';
import { planResults } from './plan-results.logic.ts';

const replyTimeoutMs = 15_000;

/** Build the personal request without forwarding any headers from the computer. */
function personalRequest(body: string, grant: Credential)
{
  const headers = {
    authorization: 'Bearer ' + grant.accessToken,
    accept: 'text/event-stream',
    'content-type': 'application/json',
  };
  const options: RequestInit = {
    method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(replyTimeoutMs),
  };
  return new Request(responsesEndpoint, options);
}

/** Send once. The provider may have processed the message even if the reply was lost. */
async function requestReply(respond: ChatGptResponses, request: Request, model: string,
  grant: Credential): Promise<ProviderReply>
{
  try {
    const response = await respond(request);
    if (response.status === limited || response.status === unavailable) {
      const code = await usageErrorCode(response);
      return usageRefusal(response.status, code);
    }
    return await privateReply(response, model, grant);
  } catch (error) {
    reportFailure('reply', error);
    return { status: refusalReason.uncertain };
  }
}

/** Save the request before giving the computer any tool instructions. */
async function checkedOutcome(result: ProviderReply, request: ModelRequest,
  record?: (calls: LocalCall[]) => Promise<void>): Promise<ProviderReply>
{
  if (result.status !== AnswerField.Completed || !result.calls)
    return result;
  try {
    if (!record)
      throw new Error('No authorised model step');
    checkCallIds(request, result.calls);
    await record(result.calls);
    return result;
  } catch (error) {
    reportFailure('reply', error);
    return { status: refusalReason.uncertain };
  }
}

/** A saved dispatch can yield a tool receipt. A refusal must stop the send. */
async function admitSend(body: string, dispatch: AdmitReply | undefined)
{
  try {
    return await dispatch?.admit(sha256Hex(body));
  } catch (error) {
    reportFailure('reply', error);
    return false;
  }
}

/** Send one checked request to the supplied in-memory provider. There is no default transport. */
export function createReply(renew: ReturnType<typeof createRenewal>,
  store: ReturnType<typeof credentialStore>, respond?: ChatGptResponses)
{
  const { currentResult, rememberOutcome } = planResults();
  const offers = createPlanOffers(store, respond !== undefined, currentResult);

  /** Recheck this caller after shared renewal and refuse any change to the grant meanwhile. */
  async function reply(owner: string, raw: PersonalReplyInput,
    fresh: () => Promise<void>, dispatch?: AdmitReply): Promise<ChatGptReply>
  {
    if (!respond)
      return { status: GrantStatus.Unavailable };
    const checked = requestSchema.safeParse(raw);
    if (!checked.success)
      return { status: GrantStatus.Refused };
    const { model } = checked.data;
    const body = chatGptRequestBody(checked.data);
    if (Buffer.byteLength(body) > maxRequestBodyBytes)
      return { status: GrantStatus.Refused };
    /** Compare this caller's saved choice even when joining another turn's renewal. */
    function matches(consentId: string)
    {
      if (dispatch?.reference === undefined) {
        return true;
      }
      const turn = { ...dispatch, model };
      return dispatch.reference === planReference(owner, consentId, turn);
    }
    const result = await renew(owner, fresh, matches, dispatch?.confirmRotation);
    if (!('grant' in result))
      return result;
    const record = await admitSend(body, dispatch);
    if (record === false)
      return { status: GrantStatus.Refused };
    const { grant } = result;
    const send = requestReply.bind(undefined, respond);
    let pending: Promise<ProviderReply> | undefined;

    /** Recheck the original turn after reading the grant. Release the queue as soon as we send. */
    async function startReply()
    {
      const request = personalRequest(body, grant);
      await requireFresh(fresh);
      if (grant.expiresAt <= Date.now())
        return;
      // Checking loaded Memory can use the last of the turn's time after access is confirmed.
      if (dispatch?.isExpired()) {
        throw new MemberAccessRefused('ChatGPT turn access expired');
      }
      pending = send(request, model, grant);
    }

    try {
      await requireFresh(fresh);
      await store.withCurrent(owner, grant, startReply);
    } catch (error) {
      if (error instanceof MemberAccessRefused)
        return { status: GrantStatus.Refused };
      reportFailure('reply', error);
      return { status: GrantStatus.Unavailable };
    }
    if (!pending)
      return { status: GrantStatus.Stale };
    const response = await pending;
    const outcome = await checkedOutcome(response, checked.data, record);
    rememberOutcome(owner, model, grant.consentId, outcome, dispatch);
    return outcome;
  }
  return { reply, ...offers };
}
