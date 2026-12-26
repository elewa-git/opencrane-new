import { creation, message, submittedObject, subscription } from './direct-chat-command.validator';
import type { DirectFixtureReply, RequestRecord } from './direct-chat-http.types';

/** Reject arrays and primitives before any fixture reads an object field. */
function _submittedFields(body: BodyInit | null | undefined)
{
  if (typeof body !== 'string')
    return undefined;
  return submittedObject.parse(JSON.parse(body));
}

/** Capture the original URL, verb and cancellation signal for each browser request. */
export function readRequest(input: RequestInfo | URL, init?: RequestInit): RequestRecord
{
  let url: string;
  if (typeof input === 'string')
    url = input;
  else if (input instanceof Request)
    url = input.url;
  else
    url = input.toString();
  const method = init?.method ?? 'GET';
  const body = _submittedFields(init?.body);
  if (body)
    return { url, method, body, signal: init?.signal };
  return { url, method, signal: init?.signal };
}

/** Include malformed replies when testing how the screen handles a refused read. */
export function reply(body: DirectFixtureReply, status = 200): Response
{
  return new Response(JSON.stringify(body), {
    status, headers: { 'content-type': 'application/json' },
  });
}

/** Require a conversation subscription with both the current position and generation. */
export function readSubscription(raw: string | undefined)
{
  if (!raw)
    throw new Error('Expected a conversation subscription');
  return subscription.parse(JSON.parse(raw));
}

/** A direct message or a direct conversation must never include an assistant request. */
export function onlyHumanCommand(path: string, body: RequestRecord['body']): boolean
{
  const contract = path === '/api/conversations' ? creation : message;
  return contract.safeParse(body).success;
}

/** Keep the exact text supplied when checking two separate conversations. */
export function requestText(request: RequestRecord): string
{
  return message.shape.text.parse(request.body?.['text']);
}

/** Require an actual id before distinguishing a resend from a second command. */
export function requestId(request: RequestRecord): string
{
  return message.shape.id.parse(request.body?.['id']);
}
