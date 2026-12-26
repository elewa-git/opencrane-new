/** @file Control local model responses and observe requests forwarded by the Gateway. */

import { createHash } from 'node:crypto';

import { WorkStatus } from '../../../conversations/examples.ts';
import { VerificationExample } from './examples.ts';

/** Return responses for one local provider with no calls carried over from a previous case. */
function initialReplies()
{
  const headers: string[] = [];
  return {
    calls: 0,
    headers,
    authorizationHash: '',
    failure: 0,
    redirect: '',
    unexpectedBody: false,
    redirects: 0,
    invalidJson: false,
    noAnswer: false,
    inputTokens: 10,
  };
}

/** Control the next local provider reply and inspect the requests it received. */
export let upstreamReplies = initialReplies();

/** Forget the previous installation’s requests before opening a new connection. */
export function resetUpstream()
{
  upstreamReplies = initialReplies();
}

/** Reply to the local Gateway without contacting a model provider. */
export function recordUpstream(req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse)
{
  upstreamReplies.calls++;
  if (upstreamReplies.invalidJson) {
    res.end('not json');
    return;
  }
  upstreamReplies.headers = Object.keys(req.headers);
  const hash = createHash('sha256');
  hash.update(req.headers.authorization ?? VerificationExample.Empty);
  upstreamReplies.authorizationHash = hash.digest('hex');
  req.resume();
  if (upstreamReplies.failure) {
    res.writeHead(upstreamReplies.failure);
    res.end('{}');
    return;
  }
  if (upstreamReplies.redirect) {
    res.writeHead(307, { location: upstreamReplies.redirect });
    res.end();
    return;
  }
  res.setHeader('content-type', 'application/json');
  if (upstreamReplies.unexpectedBody) {
    res.end('{"unexpected":true}');
    return;
  }
  if (req.url === VerificationExample.ModelList) {
    res.end('{"data":[{"id":"gpt-6-luna"}]}');
    return;
  }
  const response = { status: WorkStatus.Completed, output: [{ type: VerificationExample.Message,
    content: [{ type: VerificationExample.Text, text: 'OK' }] }],
    usage: { input_tokens: upstreamReplies.inputTokens, output_tokens: 2 } };
  if (upstreamReplies.noAnswer) {
    response.output = [];
  }
  res.end(JSON.stringify(response));
}
