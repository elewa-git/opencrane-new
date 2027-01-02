import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { expect, it, onTestFinished } from 'vitest';
import { readPersonalToolChoice } from '@opencrane/tools-personal-permissions';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { setPersonalToolChoice } from '@opencrane/tools-catalogue-access/tool-permissions';
import { approvalFixture } from '../../support/approvals/approval-fixture.ts';

type Setup = Awaited<ReturnType<typeof approvalFixture>>;

async function adminMode(setup: Setup, mode: 'allow' | 'ask' | 'block') {
  const policy = await readToolPolicy(setup.nats.store, 'test', 'fixture');
  const data = { serverId: 'fixture', connectionId: 'installed', toolName: 'write',
    toolRevision: policy.tools[0]!.revision, mode, setBy: 'alice' };
  await setup.append('mcp-fixture', 'mcp.tool_mode_set', data);
  const publication = { serverId: 'fixture', publishedBy: 'alice' };
  await setup.append('mcp-fixture', 'mcp.server_published', publication);
}

async function saveChoice(setup: Setup, mode: 'allow' | 'ask' | 'block') {
  const current = await readPersonalToolChoice(setup.nats.store, 'test', 'alice',
    'fixture', 'write');
  const command = { toolName: 'write', mode, expectedSequence: current.sequence,
    commandId: randomUUID() };
  return setPersonalToolChoice(setup.nats.store, setup.binding, 'alice', 'fixture', command);
}

/** Reject an invalid sequence even if a caller bypasses the HTTP route. */
async function _refuseInvalidSequence()
{
  const setup = await approvalFixture();
  onTestFinished(setup.close);
  const command = {
    toolName: 'write',
    mode: 'ask' as const,
    expectedSequence: -1,
    commandId: randomUUID(),
  };
  const submitted = setPersonalToolChoice(setup.nats.store, setup.binding,
    'alice', 'fixture', command);

  await expect(submitted).rejects.toThrow(z.ZodError);
  const choice = await readPersonalToolChoice(setup.nats.store, 'test', 'alice',
    'fixture', 'write');
  expect(choice.mode).toBeNull();
  expect(choice.sequence).toBe(0);
}

it('rejects an invalid direct choice before saving it', _refuseInvalidSequence, 120_000);

async function personalAsk() {
  const setup = await approvalFixture();
  onTestFinished(setup.close);
  await adminMode(setup, 'allow');
  expect((await saveChoice(setup, 'ask')).status).toBe('appended');
  expect((await setup.call()).text).toContain('approvalId');
  return setup;
}

async function allowsAlways() {
  const setup = await personalAsk();
  const { cards } = await setup.read();
  expect(cards[0]).toHaveProperty('personalChoice.canAllowAlways', true);
  expect((await saveChoice(setup, 'allow')).status).toBe('appended');
  expect((await setup.decide()).statusCode).toBe(200);
  const headers = { 'x-opencrane-approval-id': cards[0]!.approvalId };
  expect((await setup.call(undefined, headers)).status).toBe(200);
  const changedAction = '{"order":9,"note":"Changed held action","amount":1}';
  expect((await setup.call(changedAction, headers)).status).toBe(403);
  expect((await setup.call(undefined, headers)).status).toBe(403);
  expect((await setup.call('{"order":2,"note":"Next action","amount":1}')).status).toBe(200);
  expect(setup.received()).toBe(2);
  const other = await readPersonalToolChoice(setup.nats.store, 'test', 'bob', 'fixture', 'write');
  expect(other.mode).toBeNull();
  await adminMode(setup, 'ask');
  expect((await setup.call('{"order":3,"note":"Admin Ask","amount":1}')).status).toBe(403);
  const latest = await setup.read();
  expect(latest.cards.at(-1)).toHaveProperty('personalChoice.canAllowAlways', false);
  await adminMode(setup, 'block');
  const blocked = await setup.call('{"order":4,"note":"Admin Block","amount":1}');
  expect(blocked.status).toBe(403);
  expect(blocked.text).not.toContain('approval_requested');
  expect(setup.received()).toBe(2);
}

async function blocksNextCall() {
  const setup = await personalAsk();
  expect((await saveChoice(setup, 'block')).status).toBe('appended');
  expect((await setup.decide('rejected')).statusCode).toBe(200);
  const next = await setup.call('{"order":2,"note":"Blocked action","amount":1}');
  expect(next.status).toBe(403);
  expect(next.text).toContain('policy_block');
  expect(setup.received()).toBe(0);
}

async function keepsAdminAsk() {
  const setup = await approvalFixture();
  onTestFinished(setup.close);
  const response = await setup.call();
  expect(response.status, response.text).toBe(403);
  const { cards } = await setup.read();
  expect(cards[0]).toHaveProperty('personalChoice.canAllowAlways', false);
  expect((await saveChoice(setup, 'allow')).status).toBe('conflict');
  expect((await setup.decide('rejected')).statusCode).toBe(200);
  const denied = await readPersonalToolChoice(setup.nats.store, 'test', 'alice', 'fixture', 'write');
  expect(denied.mode).toBeNull();
  expect((await setup.call('{"order":2,"note":"Ask again","amount":1}')).text)
    .toContain('approvalId');
  expect(setup.received()).toBe(0);
}

it('runs the waiting and next action for personal Allow while retaining the admin ceiling',
  allowsAlways, 120_000);
it('saves Block and refuses the next action before dispatch', blocksNextCall, 120_000);
it('keeps asking for admin Ask and keeps Deny limited to one action', keepsAdminAsk, 120_000);
