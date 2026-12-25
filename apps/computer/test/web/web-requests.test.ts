import { randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { assert, expect, it, vi } from 'vitest';
import type { ProxyGrant } from '../../src/gateway/tools/proxy.types.ts';
import { parseJson } from '../../src/json/message.ts';
import { webRequests } from '../../src/web/exchange/web-requests.ts';
import type { WebReply, WebRequest, WebRefusalReason } from '../../src/web/exchange/exchange.types.ts';
import { webAccess } from '../../src/web/web-access.ts';
import { proxy } from '../../src/gateway/proxy.ts';
import { proxyControl } from '../../src/gateway/proxy-control.ts';
import { publishWebRequest } from '../support/web/publish-web-request.ts';

const exec = promisify(execFile);
const plainText = 'text/plain';
const RefusalExample = {
  Invalid: 'invalid_request',
  Failed: 'fetch_failed',
} as const satisfies Record<string, WebRefusalReason>;
type RefusedReply = Extract<WebReply, { error: string }>;

async function directory()
{
  const path = await mkdtemp(`${tmpdir()}/computer-web-`);
  await mkdir(`${path}/requests`);
  await mkdir(`${path}/responses`);
  return path;
}
async function command(path: string, output?: string)
{
  const script = `
import runpy,sys
from pathlib import Path
functions = runpy.run_path('apps/computer/src/web/opencrane-web.py')
directory = Path(sys.argv.pop(1))
functions['fetch_page'](directory)
`;
  const args = ['-c', script, path, '--session', 'conversation', 'https://example.com/'];
  if (output) {
    args.push('--output', output);
  }
  return exec('python3', args, { timeout: 10_000 });
}
async function exchangesFilesWithoutSockets()
{
  const path = await directory();
  const received: WebRequest[] = [];
  function page(input: WebRequest)
  {
    received.push(input);
    const content = Buffer.from('Fetched through the gateway.');
    const bytes = content.toString('base64');
    const result = { status: 200, contentType: plainText, bytes };
    return Promise.resolve(result);
  }
  const service = webRequests(path, page);
  try {
    const result = await command(path);
    assert.strictEqual(result.stdout, 'Fetched through the gateway.');
    const replies = await readdir(`${path}/responses`);
    assert.lengthOf(replies, 1);
    const reply = await readFile(`${path}/responses/${replies[0]!}`, 'utf8');
    const receivedBytes = Buffer.from('Fetched through the gateway.');
    const decodedText = receivedBytes.toString('base64');
    const expectedReply = { result: { status: 200, contentType: plainText,
      bytes: decodedText } };
    assert.deepEqual(parseJson(reply), expectedReply);
    assert.deepEqual(received, [{ conversation: 'conversation', url: 'https://example.com/' }]);
    assert.deepEqual(await readdir(`${path}/requests`), []);
  } finally {
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('passes a shell fetch and its downloaded bytes through the file exchange',
  exchangesFilesWithoutSockets);

async function refusesWithoutLiveTurn()
{
  const path = await directory();
  function permits()
  {
    return true;
  }
  const service = webAccess(path, 'http://127.0.0.1:1', new Map<string, ProxyGrant>(), permits);
  try {
    const refused = expect(command(path));
    await refused.rejects.toThrow('Web access requires a live assistant turn.');
  } finally {
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('refuses shell requests without a live turn before contacting the gateway', refusesWithoutLiveTurn);

async function refusesPrivateTurnWebRequest()
{
  const path = await directory();
  const controlSocket = `${path}/control.sock`;
  const options = { callerPath: `${path}/caller`, controlSocket, port: 0, webDirectory: path };
  const service = await proxy('http://127.0.0.1:1', options);
  try {
    const binding = { turnId: 'private-turn', conversation: 'conversation', generation: 1,
      inputGeneration: 1, expires: Date.now() + 60_000 };
    const caller = service.privateCaller(binding);
    caller.bind('private-thread');
    const grant = { ...binding, thread: 'private-thread', computer: 'computer-pass',
      token: 'private-turn-pass' };
    await proxyControl('/grant', grant, controlSocket);
    const refused = expect(command(path));
    await refused.rejects.toThrow('Web access requires a live assistant turn.');
  } finally {
    await service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('refuses a private Memory grant before sending a web request to the gateway',
  refusesPrivateTurnWebRequest);

async function keepsSafeFailureCause()
{
  const path = await directory();
  const records: string[] = [];
  function recordFailure(chunk: string | Uint8Array)
  {
    const bytes = Buffer.from(chunk);
    const text = bytes.toString('utf8');
    records.push(text);
    return true;
  }
  const stderr = vi.spyOn(process.stderr, 'write');
  stderr.mockImplementation(recordFailure);
  const cause: NodeJS.ErrnoException = new Error('private-cause-canary');
  cause.code = 'ECONNRESET';
  function failed()
  {
    const error = new Error('Web request failed.', { cause });
    return Promise.reject(error);
  }
  const service = webRequests(path, failed);
  try {
    const refused = expect(command(path));
    await refused.rejects.toThrow('Web request failed.');
    const log = records.join('');
    assert.include(log, 'ECONNRESET');
    assert.notInclude(log, 'private-cause-canary');
  } finally {
    service.close();
    stderr.mockRestore();
    await rm(path, { recursive: true, force: true });
  }
}
it('keeps the web failure cause in structured logs without private error messages',
  keepsSafeFailureCause);

async function servesWaitingRequest()
{
  const path = await directory();
  const releases: (() => void)[] = [];
  let started = 0;
  async function heldPage()
  {
    started++;
    if (started <= 4) {
      const ready = Promise.withResolvers<void>();
      releases.push(ready.resolve);
      await ready.promise;
    }
    return { status: 200, contentType: plainText, bytes: '' };
  }
  const service = webRequests(path, heldPage);
  const fifth = `${randomUUID()}.json`;
  try {
    const input = JSON.stringify({ conversation: 'conversation', url: 'https://example.com/' });
    for (let index = 0; index < 4; index++) {
      const name = `${randomUUID()}.json`;
      await publishWebRequest(`${path}/requests/${name}`, input);
    }
    function allBusy()
    {
      assert.strictEqual(started, 4);
    }
    await vi.waitFor(allBusy);
    const observed = Promise.withResolvers<void>();
    function changed(_event: string, name: string | null)
    {
      if (name === fifth) {
        observed.resolve();
      }
    }
    const observer = watch(`${path}/requests`, changed);
    try {
      await publishWebRequest(`${path}/requests/${fifth}`, input);
      await observed.promise;
    } finally {
      observer.close();
    }
    assert.strictEqual(started, 4);
    // Release a slot only after the fifth request has reached the watched directory.
    releases[0]!();
    async function fifthFinished()
    {
      const text = await readFile(`${path}/responses/${fifth}`, 'utf8');
      assert.deepEqual(parseJson(text), { result: {
        status: 200, contentType: plainText, bytes: '',
      } });
    }
    await vi.waitFor(fifthFinished);
    assert.strictEqual(started, 5);
  } finally {
    for (const release of releases) {
      release();
    }
    await rm(`${path}/requests/${fifth}`, { force: true });
    async function drained()
    {
      const requests = await readdir(`${path}/requests`);
      assert.deepEqual(requests, []);
    }
    await vi.waitFor(drained);
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('serves a fifth request when an active fetch releases its slot', servesWaitingRequest);

async function reportsRefusalReasons()
{
  const path = await directory();
  function failed()
  {
    return Promise.reject(new Error('Web request failed.'));
  }
  const service = webRequests(path, failed);
  async function expectReply(name: string, expected: RefusedReply)
  {
    async function replied()
    {
      const text = await readFile(`${path}/responses/${name}`, 'utf8');
      assert.deepEqual(parseJson(text), expected);
    }
    await vi.waitFor(replied);
  }
  try {
    const invalid = `${randomUUID()}.json`;
    await publishWebRequest(`${path}/requests/${invalid}`, '{}');
    const invalidReply = { reason: RefusalExample.Invalid, error: 'Web request refused.' };
    await expectReply(invalid, invalidReply);
    const valid = `${randomUUID()}.json`;
    const input = { conversation: 'conversation', url: 'https://example.com/' };
    await publishWebRequest(`${path}/requests/${valid}`, JSON.stringify(input));
    const failureReply = { reason: RefusalExample.Failed, error: 'Web request failed.' };
    await expectReply(valid, failureReply);
  } finally {
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('names invalid input and fetch failures in file replies', reportsRefusalReasons);
