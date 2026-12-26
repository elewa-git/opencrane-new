import { OpenFgaClient } from '@openfga/sdk';
import { expect, it, vi } from 'vitest';
import { sha256HexOfJson } from '@opencrane/events/digest';
import type { IssuedToken } from '@opencrane/auth/tokens';
import type { ChatGptCommand } from '@opencrane/protocol/chatgpt';
import type { ChatGptLink } from '../src/admission/chatgpt/link.ts';
import { startTestDecision } from './support/test-decision.ts';
import { fixture } from './fixture.ts';

it('only allows the active member named by a matching personal link capability', async () => {
  const f = await fixture();
  const chatGptLink = vi.fn<ChatGptLink>(async (silo, memberId, command, fresh) => {
    await fresh();
    expect({ silo, memberId, command }).toEqual({ silo: 'test', memberId: 'alice', command: status });
    return { status: 'ready' };
  });
  const status: ChatGptCommand = { action: 'status', sessionDigest: 'f'.repeat(64), origin: 'https://app.example.org' };
  const claims = { silo: 'test', memberId: 'alice', commandDigest: sha256HexOfJson(status) };
  const server = await startTestDecision(f.actor, { ...f.identity, chatGptLink }, f.binding);
  async function read(token: IssuedToken, command: ChatGptCommand = status) {
    const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
    return fetch(server.commandUrl + '/personal-plan', { headers, method: 'POST', body: JSON.stringify(command) });
  }
  try {
    const token = await f.tokens.chatGptLink(claims);
    const result = await read(token);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ status: 'ready' });
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect((await read(token, { ...status, action: 'disconnect' })).status).toBe(403);
    expect((await read(await f.tokens.budget(claims))).status).toBe(403);
    expect((await read(await f.tokens.providerVerification(claims))).status).toBe(403);
    expect((await read(await f.tokens.chatGptLink({ ...claims, silo: 'other' }))).status).toBe(403);
    expect((await read(await f.tokens.chatGptLink({ ...claims, memberId: 'unknown' }))).status).toBe(403);
    expect(chatGptLink).toHaveBeenCalledOnce();
  } finally {
    await server.close();
    await f.close();
  }
}, 60_000);

it('rejects a final write when saved membership changes during IAM verification', async () => {
  const f = await fixture();
  const written = vi.fn<() => void>();
  let removed = false;
  const chatGptLink: ChatGptLink = async (_silo, _memberId, _command, fresh) => {
    await fresh();
    const client = new OpenFgaClient(f.binding);
    const check = client.check.bind(client);
    async function removeDuringCheck(...args: Parameters<typeof check>) {
      const result = await check(...args);
      if (args[0].relation === 'member' && result.allowed && !removed) {
        await f.append('member-alice', 'member.removed', { memberId: 'alice', removedBy: 'owner' });
        removed = true;
      }
      return result;
    }
    const spy = vi.spyOn(OpenFgaClient.prototype, 'check').mockImplementation(removeDuringCheck);
    try {
      await fresh();
      written();
      return { status: 'connected' };
    } finally {
      spy.mockRestore();
    }
  };
  const server = await startTestDecision(f.actor, { ...f.identity, chatGptLink }, f.binding);
  try {
    const command: ChatGptCommand = { action: 'callback', origin: 'https://app.example.org',
      sessionDigest: 'f'.repeat(64), state: 'attempt', code: 'code' };
    const token = await f.tokens.chatGptLink({ silo: 'test', memberId: 'alice',
      commandDigest: sha256HexOfJson(command) });
    const headers = { authorization: 'Bearer ' + token.value, 'content-type': 'application/json' };
    const result = await fetch(server.commandUrl + '/personal-plan', {
      method: 'POST', headers, body: JSON.stringify(command),
    });
    expect(removed).toBe(true);
    expect(written).not.toHaveBeenCalled();
    expect(await result.json()).toEqual({ status: 'unavailable' });
  } finally {
    await server.close();
    await f.close();
  }
}, 60_000);
