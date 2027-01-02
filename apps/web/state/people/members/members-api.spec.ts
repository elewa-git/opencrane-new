import { afterEach, expect, it, vi } from 'vitest';
import {
  fetchDeparture, fetchMember, fetchMemberAccess, fetchMemberRoleStatus, fetchRemovalStatus,
  sendMemberRemoval, sendMemberRole,
} from './members-api';

function restore()
{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
afterEach(restore);

async function refused(status: number)
{
  const reply = new Response('No details', { status });
  const read = vi.spyOn(reply, 'json');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply);
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const denied = { kind: 'denied', status };
  expect(await fetchMember('alex', signal)).toEqual(denied);
  expect(await fetchMemberAccess('alex', signal)).toEqual(denied);
  expect(await fetchDeparture('alex', signal)).toEqual(denied);
  expect(await fetchMemberRoleStatus('alex', 'role-id', signal)).toEqual(denied);
  expect(await fetchRemovalStatus('alex', 'removal-id', signal)).toEqual(denied);
  expect(read).not.toHaveBeenCalled();
}
it.each([401, 403])('clears access on %i before asking for a member response body', refused);

async function malformedMember()
{
  const fetcher = vi.fn<typeof fetch>();
  const incomplete = { memberId: 'alex', displayName: 'Alex', role: 'admin' };
  fetcher.mockResolvedValueOnce(Response.json(incomplete));
  fetcher.mockResolvedValueOnce(Response.json({ rows: [] }));
  fetcher.mockResolvedValueOnce(Response.json({ complete: true }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const failed = { kind: 'failed' };
  expect(await fetchMember('alex', signal)).toEqual(failed);
  expect(await fetchMemberAccess('alex', signal)).toEqual(failed);
  expect(await fetchDeparture('alex', signal)).toEqual(failed);
}
it('does not infer permission from incomplete member, access or departure details', malformedMember);

async function lostConflictBody()
{
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValueOnce(new Response('Not JSON', { status: 409 }));
  fetcher.mockResolvedValueOnce(new Response('Not JSON', { status: 409 }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const role = await fetchMemberRoleStatus('alex', 'role-id', signal);
  const removal = await fetchRemovalStatus('alex', 'removal-id', signal);
  expect(role).toEqual({ kind: 'conflict', reason: '' });
  expect(removal).toEqual({ kind: 'failed' });
}
it('keeps a role conflict and an unreadable removal receipt distinct', lostConflictBody);

async function rejectedCommands()
{
  const fetcher = vi.fn<typeof fetch>();
  fetcher.mockResolvedValueOnce(new Response('', { status: 400 }));
  fetcher.mockResolvedValueOnce(new Response('', { status: 400 }));
  vi.stubGlobal('fetch', fetcher);
  const signal = new AbortController().signal;
  const role = await sendMemberRole('alex', {
    commandId: 'role-id', expectedSequence: 9, newRole: 'member',
  }, signal);
  const removal = await sendMemberRemoval('alex', {
    commandId: 'removal-id', expectedSequence: 9, reviewRevision: 'e'.repeat(64),
  }, signal);
  expect(role).toEqual({ kind: 'invalid' });
  expect(removal).toEqual({ kind: 'failed' });
  expect(fetcher).toHaveBeenCalledTimes(2);
}
it('keeps a rejected role distinct from an unconfirmed removal', rejectedCommands);
