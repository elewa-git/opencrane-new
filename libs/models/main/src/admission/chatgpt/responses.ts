/** @file Read a personal plan reply and release only completed text and checked tool calls. */

import { sha256Hex } from '@opencrane/events-digest';
import type { ChatGptPlanRefusal } from '@opencrane/protocol/chat';
import { z } from 'zod';
import { readResponse, readResponseText } from '@opencrane/secrets/connection-custody-response';
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets/credential-patterns';
import { maxRequestBodyBytes } from '@opencrane/models-decision-request';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { chatGptRequestBody, localCall, requestSchema, type LocalCall, type ModelRequest }
  from '../model-request.ts';
import type { credentialStore } from '@opencrane/secrets/chatgpt';
import { reportFailure, requireFresh } from './diagnostics.ts';
import { responsesEndpoint } from './provider.ts';
import type { Credential } from '@opencrane/secrets/chatgpt-schema';
import { createPlanOffers, planReference } from './plan.ts';
import type { ChatGptRenewal, createRenewal } from './renewal.ts';

const manageUsageUrl = 'https://chatgpt.com/settings/usage';
const usageError = z.object({ error: z.object({ code: z.string() }) });

/** Only the trusted provider inside models receives the authenticated request. */
export type ChatGptResponses = (request: Request) => Promise<Response>;
export type AdmitReply = {
  isExpired: () => boolean;
  confirmRotation: () => Promise<void>;
  admit: (bodyDigest: string) => Promise<(calls: LocalCall[]) => Promise<void>>;
  conversationId: string;
  turnId: string;
  reference: string | undefined;
};
type UsageRefusal =
  | { status: 'usage_limit'; manageUsageUrl: typeof manageUsageUrl }
  | { status: 'rate_limited' | 'usage_unavailable' | 'uncertain' };
type CompletedReply = { status: 'completed'; text: string; calls?: LocalCall[] };
type ProviderReply = CompletedReply | UsageRefusal;
export type ChatGptReply = Exclude<ChatGptRenewal, { expiresAt: number }> | ProviderReply;
type PlanResult = {
  consentId: string;
  model: string;
  tested: boolean;
  refusal?: ChatGptPlanRefusal;
};

const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal('response.output_text.delta'), delta: z.string() }),
  z.object({ type: z.literal('response.completed'),
    response: z.object({ status: z.literal('completed'), model: z.string() }) }),
  z.object({ type: z.literal('response.output_item.done'), item: z.unknown() }),
  z.object({ type: z.enum(['response.created', 'response.output_item.added',
    'response.function_call_arguments.delta', 'response.function_call_arguments.done',
    'response.custom_tool_call_input.delta', 'response.custom_tool_call_input.done']) }),
]);

/** Read only the error code. A missing or unreadable body cannot confirm a usage limit. */
async function usageErrorCode(response: Response)
{
  if (!response.body)
    return undefined;
  try {
    const checkLimit = usageError.safeParse.bind(usageError);
    const parsed = await readResponse(response, checkLimit);
    return parsed.data?.error.code;
  } catch (error) {
    reportFailure('reply', error);
    return undefined;
  }
}

/** A confirmed limit can apply to this app alone. Offer the member the trusted usage page. */
function usageRefusal(status: 429 | 503, code: string | undefined): UsageRefusal
{
  if (status === 429) {
    if (code === 'subscription_sharing_usage_limit_exceeded') {
      return { status: 'usage_limit', manageUsageUrl };
    }
    return { status: 'rate_limited' };
  }
  if (code === 'subscription_sharing_usage_unavailable')
    return { status: 'usage_unavailable' };
  return { status: 'uncertain' };
}

/** Join data lines within one server-sent event and ignore comments and empty frames. */
function readEvent(frame: string)
{
  const data: string[] = [];
  const lines = frame.split(/\r?\n/u);
  for (const line of lines) {
    if (line.startsWith('data:'))
      data.push(line.slice(5));
  }
  if (data.length === 0)
    return undefined;
  const json = data.join('\n');
  return event.parse(JSON.parse(json));
}

const outputItem = z.looseObject({ type: z.string(), status: z.literal('completed').optional() });

/** Accept only completed local tool requests, without granting access to the tool itself. */
function collectCall(value: unknown, calls: LocalCall[])
{
  const { status, ...item } = outputItem.parse(value);
  if (item.type === 'message' || item.type === 'reasoning')
    return;
  const call = localCall.parse(item);
  if (!call.call_id || !call.name)
    throw new Error('Missing tool identity');
  calls.push(call);
}

/** Keep text and local calls inside Models until the requested model confirms completion. */
function completedReply(stream: string, model: string): CompletedReply
{
  const frames = stream.split(/\r?\n\r?\n/u);
  const tail = frames.pop();
  if (tail?.trim())
    throw new Error('Unfinished personal reply event');
  const parts: string[] = [];
  const calls: LocalCall[] = [];
  let completed = false;
  for (const frame of frames) {
    const item = readEvent(frame);
    if (!item)
      continue;
    if (completed)
      throw new Error('Unexpected event after completion');
    if (item.type === 'response.output_text.delta')
      parts.push(item.delta);
    if (item.type === 'response.output_item.done')
      collectCall(item.item, calls);
    if (item.type === 'response.completed') {
      if (item.response.model !== model)
        throw new Error('Unexpected personal model');
      completed = true;
    }
  }
  const text = parts.join('');
  if (!completed || (!text.trim() && !calls.length))
    throw new Error('Personal reply incomplete');
  if (!calls.length)
    return { status: 'completed', text };
  return { status: 'completed', text, calls };
}

/** Check the assembled answer so a token split across events cannot reach the caller. */
async function privateReply(response: Response, model: string, grant: Credential)
{
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || !/^text\/event-stream\s*(?:;|$)/iu.test(type)) {
    await response.body?.cancel();
    throw new Error('Personal stream unavailable');
  }
  const stream = await readResponseText(response, 1_048_576);
  const reply = completedReply(stream, model);
  const fields = [reply.text];
  for (const call of reply.calls ?? []) {
    const args = call.type === 'function_call' ? call.arguments : call.input;
    fields.push(call.id ?? '', call.call_id, call.name, call.namespace ?? '', args);
  }
  const text = fields.join('');
  for (const token of [grant.accessToken, grant.refreshToken]) {
    const patterns = credentialPatterns(token);
    if (containsCredentialText(text, patterns))
      throw new Error('Unsafe personal reply');
  }
  return reply;
}

/** Build the personal request without forwarding any headers from the computer. */
function personalRequest(body: string, grant: Credential)
{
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
  grant: Credential): Promise<ProviderReply>
{
  try {
    const response = await respond(request);
    if (response.status === 429 || response.status === 503) {
      const code = await usageErrorCode(response);
      return usageRefusal(response.status, code);
    }
    return await privateReply(response, model, grant);
  } catch (error) {
    reportFailure('reply', error);
    return { status: 'uncertain' };
  }
}

/** Match only local tools offered to this model. The gateway still authorises every MCP call. */
function offeredCall(request: ModelRequest, call: LocalCall)
{
  const kind = call.type === 'function_call' ? 'function' : 'custom';
  const tools = [...request.tools ?? []];
  if (Array.isArray(request.input)) {
    for (const item of request.input) {
      if (item.type === 'additional_tools')
        tools.push(...item.tools);
    }
  }
  /** Require the exact namespace as well as the tool name. */
  function matches(tool: { type: string; name: string })
  {
    return tool.type === kind && tool.name === call.name;
  }
  for (const tool of tools) {
    if (tool.type === 'namespace') {
      if (tool.name === call.namespace && tool.tools.some(matches))
        return true;
    } else if (call.namespace === undefined && matches(tool)) {
      return true;
    }
  }
  return false;
}

/** A model cannot reissue a previous tool id to make an old result authorise a new send. */
function checkCallIds(request: ModelRequest, calls: LocalCall[])
{
  const used = new Set<string>();
  if (Array.isArray(request.input)) {
    for (const item of request.input) {
      if ('call_id' in item)
        used.add(item.call_id);
    }
  }
  for (const call of calls) {
    if (!offeredCall(request, call))
      throw new Error('Unrecognised personal tool request');
    if (used.has(call.call_id))
      throw new Error('Repeated tool identifier');
    used.add(call.call_id);
  }
}

/** Save the request before giving the computer any tool instructions. */
async function checkedOutcome(result: ProviderReply, request: ModelRequest,
  record?: (calls: LocalCall[]) => Promise<void>): Promise<ProviderReply>
{
  if (result.status !== 'completed' || !result.calls)
    return result;
  try {
    if (!record)
      throw new Error('No authorised model step');
    checkCallIds(request, result.calls);
    await record(result.calls);
    return result;
  } catch (error) {
    reportFailure('reply', error);
    return { status: 'uncertain' };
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
  const results = new Map<string, PlanResult>();

  /** A later sign-in or model change cannot inherit a result from an earlier test. */
  function currentResult(owner: string, model: string, consentId: string)
  {
    const result = results.get(owner);
    if (result?.model === model && result.consentId === consentId)
      return result;
    return undefined;
  }

  const offers = createPlanOffers(store, respond !== undefined, currentResult);

  /** Keep an unfinished tool request from qualifying a trial or clearing its earlier result. */
  function rememberOutcome(owner: string, model: string, consentId: string, outcome: ProviderReply,
    dispatch?: AdmitReply)
  {
    if (outcome.status === 'completed') {
      if (!outcome.calls)
        results.set(owner, { consentId, model, tested: true });
    } else if (dispatch) {
      // A failed trial has a result but only a previous success can qualify the plan.
      const tested = currentResult(owner, model, consentId)?.tested ?? false;
      const { conversationId, turnId } = dispatch;
      const refusal = { conversationId, turnId, reason: outcome.status };
      results.set(owner, { consentId, model, tested, refusal });
    }
  }

  /** Recheck this caller after shared renewal and refuse any change to the grant meanwhile. */
  async function reply(owner: string, raw: unknown,
    fresh: () => Promise<void>, dispatch?: AdmitReply): Promise<ChatGptReply>
  {
    if (!respond)
      return { status: 'unavailable' };
    const checked = requestSchema.safeParse(raw);
    if (!checked.success)
      return { status: 'refused' };
    const { model } = checked.data;
    const body = chatGptRequestBody(checked.data);
    if (Buffer.byteLength(body) > maxRequestBodyBytes)
      return { status: 'refused' };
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
      return { status: 'refused' };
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
        return { status: 'refused' };
      reportFailure('reply', error);
      return { status: 'unavailable' };
    }
    if (!pending)
      return { status: 'stale' };
    const response = await pending;
    const outcome = await checkedOutcome(response, checked.data, record);
    rememberOutcome(owner, model, grant.consentId, outcome, dispatch);
    return outcome;
  }
  return { reply, ...offers };
}
