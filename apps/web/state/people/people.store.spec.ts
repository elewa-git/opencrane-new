import { isSignal, signal } from '@angular/core';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../test/support/deferred-reply';
import { InviteStore } from './invitations/invite.store';
import { MembersStore } from './members/search/members.store';
import { PeopleStore } from './people.store';

function restore() {
  vi.unstubAllGlobals();
}
afterEach(restore);

function readonlyFields() {
  const people = new PeopleStore('', vi.fn());
  const invitation = new InviteStore(signal(true), vi.fn(), vi.fn());
  const members = new MembersStore(vi.fn(), vi.fn());
  const fields = [
    people.state, people.rows, people.selectedTab, people.query, people.loadedAt,
    people.drawerOpen, people.draftName, people.sending, people.operation,
    people.operationKind, people.changeReference, people.highlightedGroupId,
    people.checkTime, people.draftError, people.inviteAllowed, people.accessDetail,
    people.retryAfterNotFound, people.visibleRows, people.duplicate,
    invitation.unavailable, invitation.opened, invitation.stage, invitation.email,
    invitation.role, invitation.error, invitation.refusal, invitation.link, invitation.expiresAt,
    invitation.copyMessage, invitation.checking, invitation.sending, invitation.statusMessage,
    invitation.commandReference, members.rows, members.state, members.search,
    members.next, members.loadedAt, members.loadingMore, members.count,
  ];
  for (const field of fields) {
    expect(isSignal(field)).toBe(true);
    expect(field).not.toHaveProperty('set');
    expect(field).not.toHaveProperty('update');
  }
}

function visitsKeepTheirOwnState() {
  const first = new PeopleStore('?tab=groups', vi.fn());
  const second = new PeopleStore('', vi.fn());
  first.openDrawer();
  first.nameChanged('Sales');
  expect(first.selectedTab()).toBe('groups');
  expect(first.draftName()).toBe('Sales');
  expect(second.selectedTab()).toBe('members');
  expect(second.draftName()).toBe('');
  expect(second.drawerOpen()).toBe(false);
}

async function closeInvitation() {
  const invite = new InviteStore(signal(true), vi.fn(), vi.fn());
  const reply = deferredReply();
  const fetcher = vi.fn().mockReturnValue(reply.promise);
  vi.stubGlobal('fetch', fetcher);
  const email = 'person@example.test';
  expect(invite.open()).toBe(true);
  invite.emailChanged(email);
  const pending = invite.create();
  invite.close();
  reply.release(Response.json({
    status: 'confirmation_on_acceptance', email,
    message: 'The person is confirmed when they accept the invitation.',
  }));
  await pending;
  expect(fetcher).toHaveBeenCalledOnce();
  expect(invite.opened()).toBe(false);
  expect(invite.link()).toBe('');
}

function clearDirectory() {
  const clearInvitation = vi.fn();
  const people = new PeopleStore('', clearInvitation);
  people.setInviteAllowed(true);
  people.openDrawer();
  people.nameChanged('Sales');
  people.clearForAccessChange(403);
  expect(clearInvitation).toHaveBeenCalledOnce();
  expect(people.inviteAllowed()).toBe(false);
  expect(people.drawerOpen()).toBe(false);
  expect(people.draftName()).toBe('');
  expect(people.state()).toBe('access');
}

it('exposes read-only directory, list and invitation signals', readonlyFields);
it('keeps directory drafts and the selected tab local to each visit', visitsKeepTheirOwnState);
it('ignores an identity reply after the invitation closes', closeInvitation);
it('clears the invitation and group draft on access loss', clearDirectory);
