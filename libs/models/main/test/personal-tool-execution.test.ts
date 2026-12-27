import { z } from 'zod';
import { parseMcpCall } from '@opencrane/protocol-tools-requests/call';
import { readApproval, decideApproval } from '@opencrane/tools-approval-decisions';
import { randomUUID } from 'node:crypto';
import { expect, it, onTestFinished } from 'vitest';
import { setPersonalToolChoice } from '@opencrane/tools-catalogue-access/tool-permissions';
import type { PersonalToolChoice } from '@opencrane/protocol-tools-permissions/types';
import { fixture } from '@opencrane/models-runtime-fixture';
import { body, prepare, send } from '@opencrane/models-mcp-fixture/dispatch';

async function personalExecution() {
  const setup = await fixture();
  onTestFinished(setup.close.bind(setup));
  const headers = await prepare(setup);
  const command: PersonalToolChoice = { toolName: 'write', mode: 'block', expectedSequence: 0,
    commandId: randomUUID() };
  const blocked = await setPersonalToolChoice(setup.nats.store, setup.binding,
    'alice', 'fixture', command);
  expect(blocked.status).toBe('appended');
  const url = `${setup.options.decisionUrl}/authorize/mcp/fixture/installed`;
  const request = { method: 'POST', headers, body };
  const refused = await fetch(url, request);
  expect(refused.status).toBe(403);
  const expectedRefusal = { reason: 'policy_block' };
  expect(await refused.json()).toMatchObject(expectedRefusal);
  expect(setup.received()).toBe(0);
  if (blocked.status !== 'appended') {
    throw new Error('Expected saved Block');
  }
  const ask: PersonalToolChoice = { ...command, mode: 'ask', expectedSequence: blocked.sequence,
    commandId: randomUUID() };
  const changed = await setPersonalToolChoice(setup.nats.store, setup.binding,
    'alice', 'fixture', ask);
  expect(changed.status).toBe('appended');
  const askHeaders = { ...headers, 'x-opencrane-tool-mode': 'ask' };
  const askRequest = { method: 'POST', headers: askHeaders, body };
  const asked = await fetch(url, askRequest);
  expect(asked.status).toBe(403);
  const answer = z.object({ approvalId: z.string(), reason: z.string() }).parse(await asked.json());
  expect(answer.reason).toBe('approval_requested');
  expect(setup.received()).toBe(0);
  const approval = await readApproval(setup.nats.store, 'test', answer.approvalId);
  async function fresh() {}
  await decideApproval(setup.nats.store, 'test', answer.approvalId, 'alice',
    'approved', true, fresh, approval, setup.actor.now());
  const retryHeaders = { ...askHeaders, 'x-opencrane-approval-id': answer.approvalId };
  const retry = { ...askRequest, headers: retryHeaders };
  const approved = await fetch(url, retry);
  expect(approved.status, await approved.text()).toBe(200);
  const dispatched = await send(setup, approved.headers.get('x-opencrane-mcp-permit')!);
  expect(dispatched.status).toBe(200);
  expect(setup.received()).toBe(1);
  const parsed = parseMcpCall(body).call;
  const metadata = { ...parsed.params._meta, callId: 'call_fresh' };
  const argumentsData = { ...parsed.params.arguments, note: 'A different action' };
  const params = { ...parsed.params, arguments: argumentsData, _meta: metadata };
  const nextCall = { ...parsed, id: 'fresh', params };
  const nextBody = JSON.stringify(nextCall);
  const nextRequest = { ...askRequest, body: nextBody };
  const next = await fetch(url, nextRequest);
  const nextApproval = z.object({ approvalId: z.string() }).parse(await next.json());
  expect(next.status).toBe(403);
  expect(nextApproval.approvalId).not.toBe(answer.approvalId);
  expect(setup.received()).toBe(1);
}

it('prevents dispatch for Block and opens an approval for Ask', personalExecution, 120_000);
