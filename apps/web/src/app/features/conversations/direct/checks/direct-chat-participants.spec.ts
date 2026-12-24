import { type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { DirectChatComponent } from '../direct-chat.component';
import { reply } from '../../../../../../test/support/conversations/direct/direct-chat-http';
import type { RequestRecord } from '../../../../../../test/support/conversations/direct/direct-chat-http.types';
import { fixtureElement as root } from '../../../../../../test/support/fixture-element';
import {
  buttonNamed, enterMessage, messageField, settle,
} from '../../../../../../test/support/conversations/direct/direct-chat-controls';
import {
  createFetchFixture, cleanUpDirectChatTest, mount, eventRow,
} from '../../../../../../test/support/conversations/direct/direct-chat-fixture';

afterEach(cleanUpDirectChatTest);

async function opensGroupTranscriptWithRecordedAuthors(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  expect(groupRow).toBeDefined();
  groupRow?.click();
  await settle(fixture);
  const screen = root(fixture);
  expect(screen.textContent).toContain('Hello everyone');
  expect(screen.textContent).toContain('Chris Njeri');
  expect(screen.textContent).toContain('@agent is just text');
  expect(screen.querySelector('[aria-label="Stop"]')).toBeNull();
  expect(screen.textContent).not.toContain('Delivered');
  enterMessage(fixture, '@agent stays text');
  messageField(fixture).dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true,
  }));
  await settle(fixture);
  const groupSends = api.requests.filter((request) => request.method === 'POST'
    && request.url.endsWith('/messages'));
  expect(groupSends).toHaveLength(1);
  expect(typeof groupSends[0]?.body?.['id']).toBe('string');
  expect(groupSends[0]?.body?.['text']).toBe('@agent stays text');
  expect(root(fixture).textContent).toContain('Saved');
  fixture.destroy();
}

it('opens group history with each stored human author and no assistant controls',
  opensGroupTranscriptWithRecordedAuthors);

async function openParticipantScreen(fixture: ComponentFixture<DirectChatComponent>): Promise<void> {
  const groupRow = Array.from(root(fixture).querySelectorAll<HTMLButtonElement>('.conversation-row'))
    .find((row) => row.textContent?.includes('Chris Njeri'));
  if (!groupRow) throw new Error('Expected a group conversation row');
  groupRow.click();
  await settle(fixture);
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
}

async function opensParticipantPickerWithCreatorLockedAndStalePeopleVisible(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const screen = root(fixture);
  expect(screen.textContent).toContain('Creator · cannot leave');
  expect(screen.textContent).toContain('Removed from company');
  expect(screen.textContent).toContain('Peter Otieno');
  const creator = Array.from(screen.querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Alex Kim'));
  expect(creator?.querySelector('button')).toBeNull();
  expect(screen.querySelector('.participant-leave')).toBeNull();
  const opener = buttonNamed(fixture, 'Participants');
  const heading = root(fixture).querySelector('#participantHeading');
  await vi.waitFor(headingHasFocus.bind(null, heading));
  buttonNamed(fixture, '‹ Back to conversation').click();
  await settle(fixture);
  await vi.waitFor(openerHasFocus.bind(null, opener));
  fixture.destroy();
}

it('locks the creator and keeps a stale participant visible',
  opensParticipantPickerWithCreatorLockedAndStalePeopleVisible);

async function keepsRemovedMemberIdsOutOfClosedParticipantPanel(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  function closedGroupHistory(request: RequestRecord): Response | undefined {
    const path = new URL(request.url, location.origin).pathname;
    if (path !== '/api/conversations/group-chat/messages' || request.method !== 'GET') {
      return undefined;
    }
    const closed = { id: 'closed-group', position: 2, type: 'conversation.closed',
      time: '2026-10-06T09:00:00Z',
      data: { conversationId: 'group-chat', closedBy: 'alice' } };
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), closed],
      position: 2, generation: 1, computerState: 'not_applicable' });
  }
  api.override(closedGroupHistory);
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = root(fixture).querySelector('.participant-panel');
  expect(panel?.textContent).toContain('Former colleague');
  expect(panel?.textContent).toContain('Participants cannot be changed.');
  expect(panel?.textContent).not.toContain('stale');
  expect(panel?.querySelector('.participant-search')).toBeNull();
  expect(panel?.querySelector('.participant-action')).toBeNull();
  expect(panel?.querySelector('.participant-leave')).toBeNull();
  expect(root(fixture).textContent).toContain('This conversation is closed.');
  fixture.destroy();
}

it('keeps removed member ids out of a closed group participant panel',
  keepsRemovedMemberIdsOutOfClosedParticipantPanel);

function headingHasFocus(heading: Element | null): void {
  expect(document.activeElement).toBe(heading);
}

function openerHasFocus(opener: HTMLButtonElement): void {
  expect(document.activeElement).toBe(opener);
}

async function purgesViewAfterOwnLeave(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversationForParticipant();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  buttonNamed(fixture, 'Leave conversation').click();
  await settle(fixture);
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Unavailable');
  expect(root(fixture).textContent).not.toContain('Hello everyone');
  expect(root(fixture).textContent).not.toContain('Grace Achieng');
  expect(root(fixture).querySelector('oc-chat-composer')).toBeNull();
  expect(api.requests.some((request) => request.method === 'POST'
    && request.body?.['action'] === 'leave')).toBe(true);
  fixture.destroy();
}

it('purges the transcript and draft after a participant leaves', purgesViewAfterOwnLeave);

async function showsApplyingParticipantStatus(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  let statusReads = 0;
  function participantStillApplying(request: RequestRecord): Response | undefined {
    if (request.url.includes('/changes/')) {
      statusReads += 1;
      const commandId = request.url.split('/').at(-1);
      return reply({ status: 'appended', conversationId: 'group-chat', commandId,
        type: 'participant.removed', sequence: 5,
        projection: { content: 'current', iam: statusReads === 1 ? 'applying' : 'current' } });
    }
    return undefined;
  }
  api.override(participantStillApplying);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Change is applying.');
  expect(buttonNamed(fixture, 'Check status').disabled).toBe(false);
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Participant change confirmed.');
  fixture.destroy();
}

it('shows an applying participant change separately from an unknown reply',
  showsApplyingParticipantStatus);

async function showsColleagueWhoWentStaleAsRemoved(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function refuseStaleAdd(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      return reply({ status: 'refused' }, 403);
    }
    return undefined;
  }
  api.override(refuseStaleAdd);
  const add = Array.from(root(fixture).querySelectorAll('.eligible-list li'))
    .find((row) => row.textContent?.includes('Peter Otieno'));
  add?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Peter Otieno is removed');
  expect(root(fixture).querySelector('h1')?.textContent).not.toContain('Unavailable');
  fixture.destroy();
}

it('shows a colleague who went stale as removed without clearing the viewer',
  showsColleagueWhoWentStaleAsRemoved);

async function checksLostParticipantReplyWithoutResending(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  const remove = grace?.querySelector<HTMLButtonElement>('button');
  remove?.click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('The reply was lost');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  const posts = api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST');
  const statusReads = api.requests.filter((request) => request.url.includes('/changes/'));
  expect(posts).toHaveLength(1);
  expect(statusReads).toHaveLength(1);
  expect(statusReads[0]?.url).toContain(posts[0]?.body?.['id']);
  expect(root(fixture).textContent).toContain('result is still unknown');
  fixture.destroy();
}

it('checks a lost participant reply by its original command id without resending',
  checksLostParticipantReplyWithoutResending);

async function keepsAnUnknownParticipantCommandWithItsConversation(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  const commandId = String(api.requests.find((request) =>
    request.url.endsWith('/participants') && request.method === 'POST')?.body?.['id']);
  buttonNamed(fixture, '‹ Back to conversation').click();
  await settle(fixture);
  const otherConversation = Array.from(root(fixture).querySelectorAll('.conversation-row'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  otherConversation?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Hello everyone');
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Check the original change status');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some((request) => request.url.endsWith(`/changes/${commandId}`))).toBe(true);
  fixture.destroy();
}

it('keeps an unknown participant command with its conversation',
  keepsAnUnknownParticipantCommandWithItsConversation);

async function keepsUnknownParticipantCommandAfterWorkspaceNavigation(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = Array.from(root(fixture).querySelectorAll('.participant-list li'))
    .find((row) => row.textContent?.includes('Grace Achieng'));
  grace?.querySelector<HTMLButtonElement>('button')?.click();
  await settle(fixture);
  const commandId = String(api.requests.find((request) =>
    request.url.endsWith('/participants') && request.method === 'POST')?.body?.['id']);

  const workspaceLink = root(fixture).querySelector<HTMLAnchorElement>(
    '.back-link[href="/workspace"]');
  const navigation = new MouseEvent('click', { bubbles: true, cancelable: true });
  workspaceLink?.dispatchEvent(navigation);
  expect(navigation.defaultPrevented).toBe(true);

  buttonNamed(fixture, '‹ Back to conversation').click();
  buttonNamed(fixture, 'Participants').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Check the original change status');
  buttonNamed(fixture, 'Check status').click();
  await settle(fixture);
  expect(api.requests.filter((request) => request.url.endsWith('/participants')
    && request.method === 'POST')).toHaveLength(1);
  expect(api.requests.some((request) => request.url.endsWith(`/changes/${commandId}`))).toBe(true);
  fixture.destroy();
}

it('keeps an unknown participant command when a workspace link is clicked',
  keepsUnknownParticipantCommandAfterWorkspaceNavigation);

async function replacesParticipantsAfterSocketResync(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const currentConversation = {
    conversationId: 'group-chat', createdBy: 'alice',
    createdAt: '2026-10-06T09:00:00Z', mode: 'group',
    participantIds: ['alice', 'carol'],
  };
  function currentParticipantState(request: RequestRecord): Response | undefined {
    if (request.method !== 'GET') return undefined;
    if (request.url === '/api/conversations') return reply({ rows: [currentConversation] });
    if (request.url.endsWith('/participants')) {
      return reply({ rows: [
        { memberId: 'alice', displayName: 'Alex Kim' },
        { memberId: 'carol', displayName: 'Chris Njeri' },
      ], joinPosition: 1, accessPosition: 4, canManage: true, canLeave: false });
    }
    return undefined;
  }
  api.override(currentParticipantState);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket handler');
  const resync = {
    version: 1, topic: 'conversation', type: 'resync', conversationId: 'group-chat',
    position: 3, generation: 2,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(resync) }));
  await settle(fixture);

  const participantRows = Array.from(root(fixture).querySelectorAll(
    '.participant-list:first-of-type li'));
  expect(participantRows.some((row) => row.textContent?.includes('Grace Achieng'))).toBe(false);
  expect(participantRows.some((row) => row.textContent?.includes('Chris Njeri'))).toBe(true);
  const conversationRow = root(fixture).querySelector('.conversation-row');
  expect(conversationRow?.textContent).not.toContain('Grace Achieng');
  expect(conversationRow?.textContent).toContain('Chris Njeri');
  expect(root(fixture).querySelector('h1')?.textContent).not.toContain('Grace Achieng');
  expect(root(fixture).querySelector('h1')?.textContent).toContain('Chris Njeri');
  fixture.destroy();
}

it('replaces the participant picker and conversation title after socket resync',
  replacesParticipantsAfterSocketResync);

async function searchesAndPagesParticipantChoicesOnTheServer(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function participantSearch(request: RequestRecord): Response | undefined {
    const url = new URL(request.url, location.origin);
    if (!url.pathname.endsWith('/api/chat/colleagues')) return undefined;
    if (url.searchParams.get('q') !== 'Zara') return undefined;
    if (!url.searchParams.has('after')) {
      return reply({ rows: [{ memberId: 'zara', displayName: 'Zara Njeri' }], next: 'zara' });
    }
    return reply({ rows: [{ memberId: 'zulu', displayName: 'Zulfiqar Ali' }], next: null });
  }
  api.override(participantSearch);
  const search = root(fixture).querySelector<HTMLInputElement>('.participant-search input');
  if (!search) throw new Error('Expected the participant search field');
  search.value = 'Zara';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Zara Njeri');
  buttonNamed(fixture, 'Load more colleagues').click();
  await settle(fixture);
  expect(root(fixture).textContent).toContain('Zulfiqar Ali');
  const searches = api.requests.filter((request) =>
    new URL(request.url, location.origin).pathname === '/api/chat/colleagues');
  const lastSearchUrl = new URL(searches.at(-1)?.url ?? '/api/chat/colleagues', location.origin);
  expect(lastSearchUrl.searchParams.get('after')).toBe('zara');
  fixture.destroy();
}

it('searches and pages eligible participants on the server',
  searchesAndPagesParticipantChoicesOnTheServer);

async function trapsPhoneParticipantPickerFocus(): Promise<void> {
  vi.stubGlobal('innerWidth', 390);
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = root(fixture).querySelector<HTMLElement>('.participant-panel');
  expect(panel?.getAttribute('aria-modal')).toBe('true');
  const controls = Array.from(panel?.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled])') ?? []);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) throw new Error('Expected participant picker controls');
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  }));
  expect(document.activeElement).toBe(last);
  fixture.destroy();
}

it('traps focus inside the phone participant picker', trapsPhoneParticipantPickerFocus);

async function updatesParticipantRowsFromLiveRemoval(): Promise<void> {
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage) throw new Error('Expected a conversation socket handler');
  const participantReadsBefore = api.requests.filter((request) =>
    request.url.endsWith('/participants') && request.method === 'GET').length;
  const removedRow = {
    id: 'participant-removed-5', position: 3, type: 'participant.removed',
    time: '2026-10-06T09:01:00Z',
    data: { conversationId: 'group-chat', participantId: 'bob', removedBy: 'alice' },
  };
  const removal = {
    version: 1, topic: 'conversation', type: 'event', conversationId: 'group-chat',
    position: 3, generation: 1, row: removedRow,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(removal) }));
  await settle(fixture);

  const participantRows = Array.from(root(fixture).querySelectorAll(
    '.participant-list:first-of-type li'));
  expect(participantRows.some((row) => row.textContent?.includes('Grace Achieng'))).toBe(false);
  const participantReadsAfter = api.requests.filter((request) =>
    request.url.endsWith('/participants') && request.method === 'GET').length;
  expect(participantReadsAfter).toBe(participantReadsBefore);
  fixture.destroy();
}

it('updates participant rows from a live removal without reloading',
  updatesParticipantRowsFromLiveRemoval);
