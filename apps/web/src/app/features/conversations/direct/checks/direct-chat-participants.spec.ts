import { type ComponentFixture } from '@angular/core/testing';
import { assert, afterEach, it, vi } from 'vitest';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { chatMessageSchema, computerStateSchema } from '@opencrane/protocol-chat-feed';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { DirectResult } from '../../../../../../state/conversations/direct/requests/chat-api.types';
import { ParticipantEvent } from '../../../../../../state/conversations/direct/updates/direct-update.types';
import { ChatEndpoint } from '../../../../../../test/support/conversations/chat-endpoints';
import { ConversationMode } from '../../../../../../state/conversations/list/conversation-list.types';
import { DirectChatComponent } from '../direct-chat.component';
import { reply } from '../../../../../../test/support/conversations/direct/direct-chat-http';
import type { RequestRecord } from '../../../../../../test/support/conversations/direct/direct-chat-http.types';
import { fixtureElement as root } from '../../../../../../test/support/fixture-element';
import {
  buttonNamed, clickButton, findControl, rowWithText, visibleRows, enterMessage, messageField, settle,
} from '../../../../../../test/support/conversations/direct/direct-chat-controls';
import {
  createFetchFixture, cleanUpDirectChatTest, mount, eventRow, messagePosts,
} from '../../../../../../test/support/conversations/direct/direct-chat-fixture';

const groupHistory = '/api/conversations/group-chat/messages';
const expectedLeave = 'leave';
const searchName = 'Zara';
const progress = chatChangeSchema.shape.projection.shape.iam.enum;
const updates = chatMessageSchema.options[0].shape.type.enum;

afterEach(cleanUpDirectChatTest);

function participantWrite(request: RequestRecord): boolean
{
  return request.url.endsWith('/participants') && request.method === 'POST';
}

function participantRead(request: RequestRecord): boolean
{
  return request.url.endsWith('/participants') && request.method === 'GET';
}

function requestedLeave(request: RequestRecord): boolean
{
  return request.method === 'POST' && request.body?.['action'] === expectedLeave;
}

function statusLookup(request: RequestRecord): boolean
{
  return request.url.includes('/changes/');
}

function checkedCommand(requests: RequestRecord[], commandId: string): boolean
{
  function matches(request: RequestRecord): boolean
  {
    return request.url.endsWith(`/changes/${commandId}`);
  }
  return requests.some(matches);
}

function colleagueSearch(request: RequestRecord): boolean
{
  const address = new URL(request.url, location.origin);
  return address.pathname === ChatEndpoint.Colleagues;
}

function showsGrace(row: Element): boolean
{
  return Boolean(row.textContent?.includes('Grace Achieng'));
}

function showsChris(row: Element): boolean
{
  return Boolean(row.textContent?.includes('Chris Njeri'));
}

async function opensGroupTranscriptWithRecordedAuthors(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  const groupRow = rowWithText<HTMLButtonElement>(root(fixture), '.conversation-row', 'Chris Njeri');
  assert.isDefined(groupRow);
  groupRow?.click();
  await settle(fixture);
  const screen = root(fixture);
  assert.include(screen.textContent, 'Hello everyone');
  assert.include(screen.textContent, 'Chris Njeri');
  assert.include(screen.textContent, '@agent is just text');
  assert.isNull(screen.querySelector('[aria-label="Stop"]'));
  assert.notInclude(screen.textContent, 'Delivered');
  enterMessage(fixture, '@agent stays text');
  const composerField = messageField(fixture);
  composerField.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true,
  }));
  await settle(fixture);
  const groupSends = messagePosts(api);
  assert.lengthOf(groupSends, 1);
  assert.strictEqual(typeof groupSends[0]?.body?.['id'], 'string');
  assert.strictEqual(groupSends[0]?.body?.['text'], '@agent stays text');
  assert.include(root(fixture).textContent, 'Saved');
  fixture.destroy();
}

it('opens group history with each stored human author and no assistant controls',
  opensGroupTranscriptWithRecordedAuthors);

async function openParticipantScreen(fixture: ComponentFixture<DirectChatComponent>): Promise<void>
{
  const groupRow = rowWithText<HTMLButtonElement>(root(fixture), '.conversation-row', 'Chris Njeri');
  if (!groupRow)
    throw new Error('Expected a group conversation row');
  groupRow.click();
  await settle(fixture);
  clickButton(fixture, 'Participants');
  await settle(fixture);
}

async function opensParticipantPickerWithCreatorLockedAndStalePeopleVisible(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const screen = root(fixture);
  assert.include(screen.textContent, 'Creator · cannot leave');
  assert.include(screen.textContent, 'Removed from company');
  assert.include(screen.textContent, 'Peter Otieno');
  const creator = rowWithText(screen, '.participant-list li', 'Alex Kim');
  assert.isNull(creator?.querySelector('button'));
  assert.isNull(screen.querySelector('.participant-leave'));
  const opener = buttonNamed(fixture, 'Participants');
  const heading = findControl(fixture, '#participantHeading');
  await vi.waitFor(headingHasFocus.bind(null, heading));
  clickButton(fixture, '‹ Back to conversation');
  await settle(fixture);
  await vi.waitFor(openerHasFocus.bind(null, opener));
  fixture.destroy();
}

it('locks the creator and keeps a stale participant visible',
  opensParticipantPickerWithCreatorLockedAndStalePeopleVisible);

async function keepsRemovedMemberIdsOutOfClosedParticipantPanel(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  function closedGroupHistory(request: RequestRecord): Response | undefined
  {
    const path = new URL(request.url, location.origin).pathname;
    if (path !== groupHistory || request.method !== 'GET') {
      return undefined;
    }
    const closed = { id: 'closed-group', position: 2, type: ConversationEvent.Closed,
      time: '2026-10-06T09:00:00Z',
      data: { conversationId: 'group-chat', closedBy: 'alice' } };
    return reply({ rows: [eventRow(1, 'bob', 'Hello everyone'), closed],
      position: 2, generation: 1, computerState: computerStateSchema.enum.not_applicable });
  }
  api.override(closedGroupHistory);
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = findControl(fixture, '.participant-panel');
  assert.include(panel?.textContent, 'Former colleague');
  assert.include(panel?.textContent, 'Participants cannot be changed.');
  assert.notInclude(panel?.textContent, 'stale');
  assert.isNull(panel?.querySelector('.participant-search'));
  assert.isNull(panel?.querySelector('.participant-action'));
  assert.isNull(panel?.querySelector('.participant-leave'));
  assert.include(root(fixture).textContent, 'This conversation is closed.');
  fixture.destroy();
}

it('keeps removed member ids out of a closed group participant panel',
  keepsRemovedMemberIdsOutOfClosedParticipantPanel);

function headingHasFocus(heading: Element | null): void
{
  assert.strictEqual(document.activeElement, heading);
}

function openerHasFocus(opener: HTMLButtonElement): void
{
  assert.strictEqual(document.activeElement, opener);
}

async function purgesViewAfterOwnLeave(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversationForParticipant();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  clickButton(fixture, 'Leave conversation');
  await settle(fixture);
  assert.include(findControl(fixture, 'h1')?.textContent, 'Unavailable');
  assert.notInclude(root(fixture).textContent, 'Hello everyone');
  assert.notInclude(root(fixture).textContent, 'Grace Achieng');
  assert.isNull(findControl(fixture, 'oc-chat-composer'));
  assert.strictEqual(api.requests.some(requestedLeave), true);
  fixture.destroy();
}

it('purges the transcript and draft after a participant leaves', purgesViewAfterOwnLeave);

async function showsApplyingParticipantStatus(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  let statusReads = 0;
  function participantStillApplying(request: RequestRecord): Response | undefined
  {
    if (request.url.includes('/changes/')) {
      statusReads += 1;
      const parts = request.url.split('/');
      const commandId = parts.at(-1);
      return reply({ status: chatChangeSchema.shape.status.value, conversationId: 'group-chat', commandId,
        type: ParticipantEvent.Removed, sequence: 5,
        projection: { content: 'current', iam: statusReads === 1 ? progress.applying : progress.current } });
    }
    return undefined;
  }
  api.override(participantStillApplying);
  const grace = rowWithText(root(fixture), '.participant-list li', 'Grace Achieng');
  const change = grace?.querySelector<HTMLButtonElement>('button');
  change?.click();
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Change is applying.');
  assert.strictEqual(buttonNamed(fixture, 'Check status').disabled, false);
  clickButton(fixture, 'Check status');
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Participant change confirmed.');
  fixture.destroy();
}

it('shows an applying participant change separately from an unknown reply',
  showsApplyingParticipantStatus);

async function showsColleagueWhoWentStaleAsRemoved(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function refuseStaleAdd(request: RequestRecord): Response | undefined
  {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      return reply({ status: DirectResult.Refused }, 403);
    }
    return undefined;
  }
  api.override(refuseStaleAdd);
  const add = rowWithText(root(fixture), '.eligible-list li', 'Peter Otieno');
  const change = add?.querySelector<HTMLButtonElement>('button');
  change?.click();
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Peter Otieno is removed');
  assert.notInclude(findControl(fixture, 'h1')?.textContent, 'Unavailable');
  fixture.destroy();
}

it('shows a colleague who went stale as removed without clearing the viewer',
  showsColleagueWhoWentStaleAsRemoved);

async function checksLostParticipantReplyWithoutResending(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined
  {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/'))
      return reply({ status: DirectResult.NotFound }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = rowWithText(root(fixture), '.participant-list li', 'Grace Achieng');
  const remove = grace?.querySelector<HTMLButtonElement>('button');
  remove?.click();
  await settle(fixture);
  assert.include(root(fixture).textContent, 'The reply was lost');
  clickButton(fixture, 'Check status');
  await settle(fixture);
  const posts = api.requests.filter(participantWrite);
  const statusReads = api.requests.filter(statusLookup);
  assert.lengthOf(posts, 1);
  assert.lengthOf(statusReads, 1);
  assert.include(statusReads[0]?.url, posts[0]?.body?.['id']);
  assert.include(root(fixture).textContent, 'result is still unknown');
  fixture.destroy();
}

it('checks a lost participant reply by its original command id without resending',
  checksLostParticipantReplyWithoutResending);

async function keepsAnUnknownParticipantCommandWithItsConversation(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined
  {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/'))
      return reply({ status: DirectResult.NotFound }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = rowWithText(root(fixture), '.participant-list li', 'Grace Achieng');
  const change = grace?.querySelector<HTMLButtonElement>('button');
  change?.click();
  await settle(fixture);
  const commandId = String(api.requests.find(participantWrite)?.body?.['id']);
  clickButton(fixture, '‹ Back to conversation');
  await settle(fixture);
  const otherConversation = rowWithText(root(fixture), '.conversation-row', 'Grace Achieng');
  otherConversation?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Hello everyone');
  clickButton(fixture, 'Participants');
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Check the original change status');
  clickButton(fixture, 'Check status');
  await settle(fixture);
  assert.lengthOf(api.requests.filter(participantWrite), 1);
  assert.strictEqual(checkedCommand(api.requests, commandId), true);
  fixture.destroy();
}

it('keeps an unknown participant command with its conversation',
  keepsAnUnknownParticipantCommandWithItsConversation);

async function keepsUnknownParticipantCommandAfterWorkspaceNavigation(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function loseParticipantReply(request: RequestRecord): Response | undefined
  {
    if (request.url.endsWith('/participants') && request.method === 'POST') {
      throw new TypeError('Reply lost after append');
    }
    if (request.url.includes('/changes/'))
      return reply({ status: DirectResult.NotFound }, 404);
    return undefined;
  }
  api.override(loseParticipantReply);
  const grace = rowWithText(root(fixture), '.participant-list li', 'Grace Achieng');
  const change = grace?.querySelector<HTMLButtonElement>('button');
  change?.click();
  await settle(fixture);
  const commandId = String(api.requests.find(participantWrite)?.body?.['id']);

  const workspaceLink = findControl<HTMLAnchorElement>(fixture,
    '.back-link[href="/workspace"]');
  const navigation = new MouseEvent('click', { bubbles: true, cancelable: true });
  workspaceLink?.dispatchEvent(navigation);
  assert.strictEqual(navigation.defaultPrevented, true);

  clickButton(fixture, '‹ Back to conversation');
  clickButton(fixture, 'Participants');
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Check the original change status');
  clickButton(fixture, 'Check status');
  await settle(fixture);
  assert.lengthOf(api.requests.filter(participantWrite), 1);
  assert.strictEqual(checkedCommand(api.requests, commandId), true);
  fixture.destroy();
}

it('keeps an unknown participant command when a workspace link is clicked',
  keepsUnknownParticipantCommandAfterWorkspaceNavigation);

async function replacesParticipantsAfterSocketResync(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const currentConversation = {
    conversationId: 'group-chat', createdBy: 'alice',
    createdAt: '2026-10-06T09:00:00Z', mode: ConversationMode.Group,
    participantIds: ['alice', 'carol'],
  };
  function currentParticipantState(request: RequestRecord): Response | undefined
  {
    if (request.method !== 'GET')
      return undefined;
    if (request.url === ChatEndpoint.Conversations)
      return reply({ rows: [currentConversation] });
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
  if (!socket?.onmessage)
    throw new Error('Expected a conversation socket handler');
  const resync = {
    version: 1, topic: 'conversation', type: updates.resync, conversationId: 'group-chat',
    position: 3, generation: 2,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(resync) }));
  await settle(fixture);

  const participantRows = Array.from(visibleRows(fixture,
    '.participant-list:first-of-type li'));
  assert.strictEqual(participantRows.some(showsGrace), false);
  assert.strictEqual(participantRows.some(showsChris), true);
  const conversationRow = findControl(fixture, '.conversation-row');
  assert.notInclude(conversationRow?.textContent, 'Grace Achieng');
  assert.include(conversationRow?.textContent, 'Chris Njeri');
  assert.notInclude(findControl(fixture, 'h1')?.textContent, 'Grace Achieng');
  assert.include(findControl(fixture, 'h1')?.textContent, 'Chris Njeri');
  fixture.destroy();
}

it('replaces the participant picker and conversation title after socket resync',
  replacesParticipantsAfterSocketResync);

async function searchesAndPagesParticipantChoicesOnTheServer(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  function participantSearch(request: RequestRecord): Response | undefined
  {
    const url = new URL(request.url, location.origin);
    if (!url.pathname.endsWith(ChatEndpoint.Colleagues))
      return undefined;
    if (url.searchParams.get('q') !== searchName)
      return undefined;
    if (!url.searchParams.has('after')) {
      return reply({ rows: [{ memberId: 'zara', displayName: 'Zara Njeri' }], next: 'zara' });
    }
    return reply({ rows: [{ memberId: 'zulu', displayName: 'Zulfiqar Ali' }], next: null });
  }
  api.override(participantSearch);
  const search = findControl<HTMLInputElement>(fixture, '.participant-search input');
  if (!search)
    throw new Error('Expected the participant search field');
  search.value = searchName;
  search.dispatchEvent(new Event('input', { bubbles: true }));
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Zara Njeri');
  clickButton(fixture, 'Load more colleagues');
  await settle(fixture);
  assert.include(root(fixture).textContent, 'Zulfiqar Ali');
  const searches = api.requests.filter(colleagueSearch);
  const lastSearchUrl = new URL(searches.at(-1)?.url ?? ChatEndpoint.Colleagues, location.origin);
  assert.strictEqual(lastSearchUrl.searchParams.get('after'), 'zara');
  fixture.destroy();
}

it('searches and pages eligible participants on the server',
  searchesAndPagesParticipantChoicesOnTheServer);

async function trapsPhoneParticipantPickerFocus(): Promise<void>
{
  vi.stubGlobal('innerWidth', 390);
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const panel = findControl<HTMLElement>(fixture, '.participant-panel');
  assert.strictEqual(panel?.getAttribute('aria-modal'), 'true');
  const controls = Array.from(panel?.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled])') ?? []);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last)
    throw new Error('Expected participant picker controls');
  last.focus();
  last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.strictEqual(document.activeElement, first);
  first.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Tab', shiftKey: true, bubbles: true, cancelable: true,
  }));
  assert.strictEqual(document.activeElement, last);
  fixture.destroy();
}

it('traps focus inside the phone participant picker', trapsPhoneParticipantPickerFocus);

async function updatesParticipantRowsFromLiveRemoval(): Promise<void>
{
  const api = createFetchFixture();
  api.addGroupConversation();
  const fixture = await mount(api);
  await openParticipantScreen(fixture);
  const socket = api.sockets.at(-1);
  if (!socket?.onmessage)
    throw new Error('Expected a conversation socket handler');
  const participantReadsBefore = api.requests.filter(participantRead).length;
  const removedRow = {
    id: 'participant-removed-5', position: 3, type: ParticipantEvent.Removed,
    time: '2026-10-06T09:01:00Z',
    data: { conversationId: 'group-chat', participantId: 'bob', removedBy: 'alice' },
  };
  const removal = {
    version: 1, topic: 'conversation', type: updates.event, conversationId: 'group-chat',
    position: 3, generation: 1, row: removedRow,
  };
  socket.onmessage(new MessageEvent('message', { data: JSON.stringify(removal) }));
  await settle(fixture);

  const participantRows = Array.from(visibleRows(fixture,
    '.participant-list:first-of-type li'));
  assert.strictEqual(participantRows.some(showsGrace), false);
  const participantReadsAfter = api.requests.filter(participantRead).length;
  assert.strictEqual(participantReadsAfter, participantReadsBefore);
  fixture.destroy();
}

it('updates participant rows from a live removal without reloading',
  updatesParticipantRowsFromLiveRemoval);
