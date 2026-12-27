/** @file Read a personal plan reply and release only completed text and checked tool calls. */

import { z } from 'zod';

import { sha256Hex } from '@opencrane/events-digest';
import { maxRequestBodyBytes } from '@opencrane/models-decision-request';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { chatGptPlanRefusalSchema } from '@opencrane/protocol-models-chatgpt/plan';
import type { ChatGptPlanRefusal } from '@opencrane/protocol-models-chatgpt/plan/types';
import { messageJsonSchema } from '@opencrane/protocol-json';
import type { credentialStore } from '@opencrane/secrets-chatgpt';
import type { Credential } from '@opencrane/secrets-chatgpt/schema';
import { readResponse, readResponseText } from '@opencrane/secrets-replies';
import { containsCredentialText, credentialPatterns } from '@opencrane/secrets-redaction';

import { chatGptRequestBody, localCall, requestSchema, ToolKind } from '@opencrane/models-requests';
import type { LocalCall, ModelRequest } from '@opencrane/models-requests/types';
import { AnswerField, ResponseEvent } from '@opencrane/models-requests/values';
import { reportFailure, requireFresh } from '@opencrane/models-chatgpt-plan/diagnostics';
import { createPlanOffers, planReference } from '@opencrane/models-chatgpt-plan';
import { manageUsageUrl, responsesEndpoint } from '@opencrane/models-chatgpt-sign-in/provider';
import { GrantStatus } from '@opencrane/models-chatgpt-sign-in/types';
import type { createRenewal } from '@opencrane/models-chatgpt-sign-in/renewal';
import type {
  AdmitReply, ChatGptReply, ChatGptResponses, CompletedReply, OfferedTool,
  PersonalReplyInput, ProviderReply, UsageRefusal,
} from './responses.types.ts';

const maximumReplyBytes = 1_048_576;
const replyTimeoutMs = 15_000;
const dataPrefix = 'data:';
const noText = '';
const limited = 429;
const unavailable = 503;
const planLimit = 'subscription_sharing_usage_limit_exceeded';
const planUnavailable = 'subscription_sharing_usage_unavailable';
const refusalReason = chatGptPlanRefusalSchema.shape.reason.enum;
const usageError = z.object({ error: z.object({ code: z.string() }) });

type PlanResult = {
  consentId: string;
  model: string;
  tested: boolean;
  refusal?: ChatGptPlanRefusal;
};

const completedStatus = z.literal(AnswerField.Completed);
const completedResponse = z.object({ status: completedStatus, model: z.string() });
const intermediate = [
  ResponseEvent.Created, ResponseEvent.ItemAdded,
  ResponseEvent.FunctionDelta, ResponseEvent.FunctionDone,
  ResponseEvent.CustomDelta, ResponseEvent.CustomDone,
] as const;
/** Let the event require the field so a missing item keeps its original validation error. */
const suppliedItem = messageJsonSchema.optional();
const requiredItem = suppliedItem.nonoptional();
const event = z.discriminatedUnion('type', [
  z.object({ type: z.literal(ResponseEvent.TextDelta), delta: z.string() }),
  z.object({ type: z.literal(ResponseEvent.Completed), response: completedResponse }),
  z.object({ type: z.literal(ResponseEvent.ItemDone), item: requiredItem }),
  z.object({ type: z.enum(intermediate) }),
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
function usageRefusal(status: typeof limited | typeof unavailable,
  code: string | undefined): UsageRefusal
{
  if (status === limited) {
    if (code === planLimit) {
      return { status: refusalReason.usage_limit, manageUsageUrl };
    }
    return { status: refusalReason.rate_limited };
  }
  if (code === planUnavailable)
    return { status: refusalReason.usage_unavailable };
  return { status: refusalReason.uncertain };
}

/** Join data lines within one server-sent event and ignore comments and empty frames. */
function readEvent(frame: string)
{
  const data: string[] = [];
  const lines = frame.split(/\r?\n/u);
  for (const line of lines) {
    if (line.startsWith(dataPrefix))
      data.push(line.slice(dataPrefix.length));
  }
  if (data.length === 0)
    return undefined;
  const json = data.join('\n');
  return event.parse(JSON.parse(json));
}

const outputFields = z.object({ type: z.string(), status: completedStatus.optional() });
const outputItem = outputFields.catchall(messageJsonSchema);

/** Accept only completed local tool requests, without granting access to the tool itself. */
function collectCall(value: z.core.util.JSONType, calls: LocalCall[])
{
  const { status, ...item } = outputItem.parse(value);
  if (item.type === AnswerField.Message || item.type === AnswerField.Reasoning)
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
    if (item.type === ResponseEvent.TextDelta)
      parts.push(item.delta);
    if (item.type === ResponseEvent.ItemDone)
      collectCall(item.item, calls);
    if (item.type === ResponseEvent.Completed) {
      if (item.response.model !== model)
        throw new Error('Unexpected personal model');
      completed = true;
    }
  }
  const text = parts.join('');
  if (!completed || (!text.trim() && !calls.length))
    throw new Error('Personal reply incomplete');
  if (!calls.length)
    return { status: AnswerField.Completed, text };
  return { status: AnswerField.Completed, text, calls };
}

/** Check the assembled answer so a token split across events cannot reach the caller. */
async function privateReply(response: Response, model: string, grant: Credential)
{
  const type = response.headers.get('content-type') ?? noText;
  if (!response.ok || !/^text\/event-stream\s*(?:;|$)/iu.test(type)) {
    await response.body?.cancel();
    throw new Error('Personal stream unavailable');
  }
  const stream = await readResponseText(response, maximumReplyBytes);
  const reply = completedReply(stream, model);
  const fields = [reply.text];
  for (const call of reply.calls ?? []) {
    const args = call.type === ToolKind.FunctionCall ? call.arguments : call.input;
    fields.push(call.id ?? noText, call.call_id, call.name, call.namespace ?? noText, args);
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

/** Match only local tools offered to this model. The gateway still authorises every MCP call. */
function offeredCall(request: ModelRequest, call: LocalCall)
{
  const kind = call.type === ToolKind.FunctionCall ? ToolKind.Function : ToolKind.Custom;
  const tools = [...request.tools ?? []];
  if (Array.isArray(request.input)) {
    for (const item of request.input) {
      if (item.type === ToolKind.Additional)
        tools.push(...item.tools);
    }
  }
  /** Require the exact namespace as well as the tool name. */
  function matches(tool: OfferedTool)
  {
    return tool.type === kind && tool.name === call.name;
  }
  for (const tool of tools) {
    if (tool.type === ToolKind.Namespace) {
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

/** Keep each trial and refusal with the same consent, model and in-memory provider. */
function planResults()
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

  /** Keep an unfinished tool request from qualifying a trial or clearing its earlier result. */
  function rememberOutcome(owner: string, model: string, consentId: string, outcome: ProviderReply,
    dispatch?: AdmitReply)
  {
    if (outcome.status === AnswerField.Completed) {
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

  return { currentResult, rememberOutcome };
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
