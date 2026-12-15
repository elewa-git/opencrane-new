import { isDeepStrictEqual } from 'node:util';
import { sha256Hex } from '@opencrane/events/digest';
import type { ChatGptPlanRefusal } from '@opencrane/protocol';
import { z } from 'zod';
import { readResponse, readResponseText } from '../connection-custody-response.ts';
import { containsCredentialText, credentialPatterns } from '../credential-patterns.ts';
import { maxRequestBodyBytes } from '../decision-request-body.ts';
import { MemberAccessRefused } from '../member-authority.ts';
import { chatGptRequestBody, requestSchema } from '../model-request.ts';
import type { credentialStore } from './credentials.ts';
import { reportFailure, requireFresh } from './diagnostics.ts';
import { responsesEndpoint, type Credential } from './provider.ts';
import { planReference } from './plan.ts';
import type { ChatGptRenewal, createRenewal } from './renewal.ts';

const manageUsageUrl = 'https://chatgpt.com/settings/usage';
const usageError = z.object({ error: z.object({ code: z.string() }) });

/** Only the trusted provider inside models receives the authenticated request. */
export type ChatGptResponses = (request: Request) => Promise<Response>;
export type AdmitReply = {
  admit: (bodyDigest: string) => Promise<void>;
  conversationId: string;
  turnId: string;
  reference: string | undefined;
};
type UsageRefusal =
  | { status: 'usage_limit'; manageUsageUrl: typeof manageUsageUrl }
  | { status: 'rate_limited' | 'usage_unavailable' | 'uncertain' };
type ProviderReply = { status: 'completed'; text: string } | UsageRefusal;
export type ChatGptReply = Exclude<ChatGptRenewal, { expiresAt: number }> | ProviderReply;
type TestedPlan = { consentId: string; model: string; refusal?: ChatGptPlanRefusal };

const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('response.output_text.delta'), delta: z.string() }),
  z.object({ type: z.literal('response.completed'),
    response: z.object({ status: z.literal('completed'), model: z.string() }) }),
  z.object({ type: z.enum(['response.created', 'response.output_item.added',
    'response.output_item.done']) }),
]);

/** Read only the error code. A missing or unreadable body cannot confirm a usage limit. */
async function usageErrorCode(response: Response) {
  if (!response.body) return undefined;
  try {
    const body = await readResponse(response);
    const parsed = usageError.safeParse(body);
    return parsed.data?.error.code;
  } catch (error) {
    reportFailure('reply', error);
    return undefined;
  }
}

/** A confirmed limit can apply to this app alone. Offer the member the trusted usage page. */
function usageRefusal(status: 429 | 503, code: string | undefined): UsageRefusal {
  if (status === 429) {
    if (code === 'subscription_sharing_usage_limit_exceeded') {
      return { status: 'usage_limit', manageUsageUrl };
    }
    return { status: 'rate_limited' };
  }
  if (code === 'subscription_sharing_usage_unavailable') return { status: 'usage_unavailable' };
  return { status: 'uncertain' };
}

/** Keep the last failed follow-up with its tested plan. A failed trial proves no access. */
function recordRefusal(proof: TestedPlan | undefined, dispatch: AdmitReply | undefined,
  reason: UsageRefusal['status']) {
  if (!proof || !dispatch) return;
  const { conversationId, turnId } = dispatch;
  proof.refusal = { conversationId, turnId, reason };
}

/** Join data lines within one server-sent event and ignore comments and empty frames. */
function readEvent(frame: string) {
  const data: string[] = [];
  const lines = frame.split(/\r?\n/u);
  for (const line of lines) {
    if (line.startsWith('data:')) data.push(line.slice(5));
  }
  if (data.length === 0) return undefined;
  const json = data.join('\n');
  return event.parse(JSON.parse(json));
}

/** Keep partial text inside models until the requested model confirms completion. */
function completedText(stream: string, model: string) {
  const frames = stream.split(/\r?\n\r?\n/u);
  const tail = frames.pop();
  if (tail?.trim()) throw new Error('Unfinished personal reply event');
  const parts: string[] = [];
  let completed = false;
  for (const frame of frames) {
    const item = readEvent(frame);
    if (!item) continue;
    if (completed) throw new Error('Unexpected event after completion');
    if (item.type === 'response.output_text.delta') parts.push(item.delta);
    if (item.type === 'response.completed') {
      if (item.response.model !== model) throw new Error('Unexpected personal model');
      completed = true;
    }
  }
  const text = parts.join('');
  if (!completed || !text.trim()) throw new Error('Personal reply incomplete');
  return text;
}

/** Check the assembled answer so a token split across events cannot reach the caller. */
async function privateReply(response: Response, model: string, grant: Credential) {
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !/^text\/event-stream\s*(?:;|$)/iu.test(type)) {
    await response.body?.cancel();
    throw new Error('Personal stream unavailable');
  }
  const stream = await readResponseText(response, 1_048_576);
  const text = completedText(stream, model);
  for (const token of [grant.accessToken, grant.refreshToken]) {
    const patterns = credentialPatterns(token);
    if (containsCredentialText(text, patterns)) throw new Error('Unsafe personal reply');
  }
  return text;
}

/** Build the personal request without forwarding any headers from the computer. */
function personalRequest(body: string, grant: Credential) {
  const headers = {
    authorization: 'Bearer ' + grant.accessToken,
    accept: 'text/event-stream',
    'content-type': 'application/json',
  };
  return new Request(responsesEndpoint, {
    method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
}

/** Send once. The provider may have processed the message even if the reply was lost. */
async function requestReply(respond: ChatGptResponses, request: Request, model: string,
  grant: Credential): Promise<ProviderReply> {
  try {
    const response = await respond(request);
    if (response.status === 429 || response.status === 503) {
      const code = await usageErrorCode(response);
      return usageRefusal(response.status, code);
    }
    const text = await privateReply(response, model, grant);
    return { status: 'completed', text };
  } catch (error) {
    reportFailure('reply', error);
    return { status: 'uncertain' };
  }
}

/** Send one checked request to the supplied in-memory provider. There is no default transport. */
export function createReply(renew: ReturnType<typeof createRenewal>,
  store: ReturnType<typeof credentialStore>, respond?: ChatGptResponses) {
  const completed = new Map<string, TestedPlan>();

  /** A later sign-in or model change cannot inherit a result from an earlier test. */
  function testedPlan(owner: string, model: string, consentId: string) {
    const proof = completed.get(owner);
    if (proof?.model === model && proof.consentId === consentId) return proof;
    return undefined;
  }

  /** Offer a trial only with a test provider. Reading the current grant never renews it. */
  async function planAvailability(owner: string, model: string) {
    if (!respond) {
      return null;
    }
    const grant = await store.read(owner);
    if (!grant || grant.revoked) {
      return null;
    }
    const proof = testedPlan(owner, model, grant.consentId);
    const tested = Boolean(proof);
    const account = grant.email ? { tested, email: grant.email } : { tested };
    if (proof?.refusal) return { ...account, refusal: proof.refusal };
    return account;
  }

  /** Recheck this caller after shared renewal and refuse any change to the grant meanwhile. */
  async function reply(owner: string, raw: unknown,
    fresh: () => Promise<void>, dispatch?: AdmitReply): Promise<ChatGptReply> {
    if (!respond) return { status: 'unavailable' };
    const checked = requestSchema.safeParse(raw);
    if (!checked.success) return { status: 'refused' };
    const { model } = checked.data;
    const body = chatGptRequestBody(checked.data);
    if (Buffer.byteLength(body) > maxRequestBodyBytes) return { status: 'refused' };
    /** Compare this caller's saved choice even when joining another turn's renewal. */
    function matches(consentId: string) {
      if (dispatch?.reference === undefined) {
        return true;
      }
      const turn = { ...dispatch, model };
      return dispatch.reference === planReference(owner, consentId, turn);
    }
    const result = await renew(owner, fresh, matches);
    if (!('grant' in result)) return result;
    if (dispatch) {
      try {
        await dispatch.admit(sha256Hex(body));
      } catch (error) {
        reportFailure('reply', error);
        return { status: 'refused' };
      }
    }
    const { grant } = result;
    let request: Request;
    try {
      await requireFresh(fresh);
      const current = await store.read(owner);
      if (!isDeepStrictEqual(current, grant) || grant.expiresAt <= Date.now()) {
        return { status: 'stale' };
      }
      request = personalRequest(body, grant);
    } catch (error) {
      if (error instanceof MemberAccessRefused) return { status: 'refused' };
      reportFailure('reply', error);
      return { status: 'unavailable' };
    }
    const outcome = await requestReply(respond, request, model, grant);
    if (outcome.status === 'completed') {
      completed.set(owner, { consentId: grant.consentId, model });
    } else {
      const proof = testedPlan(owner, model, grant.consentId);
      recordRefusal(proof, dispatch, outcome.status);
    }
    return outcome;
  }
  return { reply, planAvailability };
}
