import { signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { InviteStore } from './invite.store';

const email = 'alex@example.test';
const identity = {
  status: 'confirmation_on_acceptance', email,
  message: 'The person is confirmed when they accept the invitation.',
};

function restore()
{
  vi.unstubAllGlobals();
}
afterEach(restore);

function prepare()
{
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  const invite = new InviteStore(signal(true), vi.fn(), vi.fn());
  expect(invite.open()).toBe(true);
  invite.emailChanged(email);
  return { invite, fetcher };
}

async function malformedAddress()
{
  const { invite, fetcher } = prepare();
  fetcher.mockResolvedValueOnce(Response.json({ email }));
  await invite.create();
  expect(fetcher).toHaveBeenCalledOnce();
  expect(invite.stage()).toBe('refused');
  expect(invite.refusal()).toBe('The address could not be checked. Nothing was created.');
}
it('does not send an invitation when an identity reply only echoes the email', malformedAddress);

async function malformedChange()
{
  const { invite, fetcher } = prepare();
  fetcher.mockResolvedValueOnce(Response.json(identity));
  fetcher.mockResolvedValueOnce(new Response('No confirmation'));
  const incomplete = { status: 'recorded', commandId: 'id', result: { link: 'invalid' } };
  fetcher.mockResolvedValueOnce(Response.json(incomplete));
  fetcher.mockResolvedValueOnce(new Response('', { status: 404 }));
  await invite.create();
  const reference = invite.commandReference();
  expect(reference).not.toBe('');
  expect(invite.stage()).toBe('unknown');
  expect(invite.statusMessage()).toBe('Could not check the request. Check status again.');
  expect(invite.link()).toBe('');
  invite.drawerClosed();
  await invite.checkStatus();
  expect(invite.commandReference()).toBe(reference);
  expect(fetcher).toHaveBeenCalledTimes(4);
  const first = fetcher.mock.calls[2];
  const second = fetcher.mock.calls[3];
  expect(first?.[0]).toContain('/command-changes/' + reference);
  expect(first?.[1]?.method).toBe('GET');
  expect(second).toEqual(first);
}
it('keeps an incomplete receipt for a read of the same invitation without resending', malformedChange);

async function refused(reason: string | number, message: string)
{
  const { invite, fetcher } = prepare();
  fetcher.mockResolvedValueOnce(Response.json(identity));
  const body = { status: 'refused', reason };
  fetcher.mockResolvedValueOnce(Response.json(body, { status: 409 }));
  await invite.create();
  expect(invite.stage()).toBe('refused');
  expect(invite.refusal()).toBe(message);
  expect(invite.commandReference()).toBe('');
  expect(fetcher).toHaveBeenCalledTimes(2);
}
it.each([
  ['already_member', 'This person is already a member. Nothing was created.'],
  ['constructor', 'The invitation was refused. Nothing was created.'],
  [409, 'The invitation was refused. Nothing was created.'],
] as const)('only displays recognised invitation guidance for %s', refused);
