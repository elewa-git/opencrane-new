/** @file Request a verified execution stop from the Computer supervisor. */

import { readFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { stopPath, supervisorSocket } from './executor/control.ts';
import { jsonObject, parseJson } from './json/message.ts';
import type { JsonValue } from './json/message.types.ts';

const maximumMessageBytes = 16_384;
const stopDeadlineMs = 12_000;
const stopUnavailable = 'Stop unavailable';

/** Read a bounded JSON command before contacting the supervisor. */
async function boundedJson(stream: AsyncIterable<string | Buffer>): Promise<JsonValue>
{
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk))
      throw new Error(stopUnavailable);
    size += chunk.length;
    if (size > maximumMessageBytes)
      throw new Error(stopUnavailable);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return parseJson(bytes.toString());
}

/** Wait for the local supervisor's stop receipt. */
async function stop()
{
  if (process.getuid?.() !== 0)
    throw new Error('Root required');
  const input = jsonObject(await boundedJson(process.stdin));
  const saved = readFileSync('/run/executor/credentials/computer.json', 'utf8');
  const identity = jsonObject(JSON.parse(saved));
  if (input['computerId'] !== identity['computer']
    || input['generation'] !== identity['generation']
    || input['podUid'] !== identity['podUid'] || input['podUid'] !== process.env['POD_UID']) {
    throw new Error(stopUnavailable);
  }
  const binding = { generation: input['generation'], podUid: input['podUid'],
    takeoverId: input['takeoverId'], affectedTurnIds: input['affectedTurnIds'] };
  /** Send the stop request over the private control socket. */
  function send(resolve: (value: JsonValue) => void, reject: (error: Error) => void)
  {
    /** Read the supervisor's answer before accepting the result. */
    function receive(response: IncomingMessage)
    {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(stopUnavailable));
        return;
      }
      const body = boundedJson(response);
      void body.then(resolve, reject);
    }
    const options = { socketPath: supervisorSocket, path: stopPath, method: 'POST' };
    const outgoing = request(options, receive);
    /** Reject a request when the local connection fails. */
    function failed()
    {
      reject(new Error(stopUnavailable));
    }
    outgoing.on('error', failed);
    outgoing.end(JSON.stringify(binding));
  }
  const receipt = await new Promise<JsonValue>(send);
  process.stdout.write(JSON.stringify(receipt));
}

/** Report that the supervisor could not confirm a stop. */
function unavailable()
{
  process.stderr.write(stopUnavailable + '\n');
  process.exitCode = 1;
}
/** End a request that exceeded its response deadline. */
function timedOut()
{
  process.exit(1);
}
const timer = setTimeout(timedOut, stopDeadlineMs);
/** Handle a completed response without disclosing private input. */
function finished()
{
  clearTimeout(timer);
}
const stopping = stop();
const handled = stopping.catch(unavailable);
void handled.finally(finished);
