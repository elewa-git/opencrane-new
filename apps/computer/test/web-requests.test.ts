import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { expect, it } from 'vitest';
import { webRequests, type WebRequest } from '../src/web-requests.ts';
import { webAccess } from '../src/web-access.ts';
import { proxy } from '../src/proxy.ts';
import { proxyControl } from '../src/proxy-control.ts';

const exec = promisify(execFile);
async function directory() {
  const path = await mkdtemp(`${tmpdir()}/computer-web-`);
  await mkdir(`${path}/requests`);
  await mkdir(`${path}/responses`);
  return path;
}
async function command(path: string, output?: string) {
  const script = `
import runpy,sys
from pathlib import Path
functions = runpy.run_path('apps/computer/src/opencrane-web.py')
directory = Path(sys.argv.pop(1))
functions['fetch_page'](directory)
`;
  const args = ['-c', script, path, '--session', 'conversation', 'https://example.com/'];
  if (output) args.push('--output', output);
  return exec('python3', args, { timeout: 10_000 });
}
async function exchangesFilesWithoutSockets() {
  const path = await directory();
  const received: WebRequest[] = [];
  function page(input: WebRequest) {
    received.push(input);
    const result = { status: 200, contentType: 'text/plain',
      bytes: Buffer.from('Fetched through the gateway.').toString('base64') };
    return Promise.resolve(result);
  }
  const service = webRequests(path, page);
  try {
    expect((await command(path)).stdout).toBe('Fetched through the gateway.');
    expect(received).toEqual([{ conversation: 'conversation', url: 'https://example.com/' }]);
    expect(await readdir(`${path}/requests`)).toEqual([]);
  } finally {
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('passes a shell fetch and its downloaded bytes through the file exchange',
  exchangesFilesWithoutSockets);

async function refusesWithoutLiveTurn() {
  const path = await directory();
  function permits() { return true; }
  const service = webAccess(path, 'http://127.0.0.1:1', new Map(), permits);
  try {
    await expect(command(path)).rejects.toThrow('Web access requires a live assistant turn.');
  } finally {
    service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('refuses shell requests without a live turn before contacting the gateway', refusesWithoutLiveTurn);

async function refusesPrivateTurnWebRequest() {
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
    await expect(command(path)).rejects.toThrow('Web access requires a live assistant turn.');
  } finally {
    await service.close();
    await rm(path, { recursive: true, force: true });
  }
}
it('refuses a private Memory grant before sending a web request to the gateway',
  refusesPrivateTurnWebRequest);

async function keepsSafeFailureCause() {
  const { vi } = await import('vitest');
  const path = await directory();
  const records: string[] = [];
  function recordFailure(chunk: string | Uint8Array) {
    records.push(Buffer.from(chunk).toString('utf8'));
    return true;
  }
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(recordFailure);
  const cause: NodeJS.ErrnoException = new Error('private-cause-canary');
  cause.code = 'ECONNRESET';
  function failed() {
    const error = new Error('Web request failed.', { cause });
    return Promise.reject(error);
  }
  const service = webRequests(path, failed);
  try {
    await expect(command(path)).rejects.toThrow('Web request failed.');
    const log = records.join('');
    expect(log).toContain('ECONNRESET');
    expect(log).not.toContain('private-cause-canary');
  } finally {
    service.close();
    stderr.mockRestore();
    await rm(path, { recursive: true, force: true });
  }
}
it('keeps the web failure cause in structured logs without private error messages',
  keepsSafeFailureCause);
