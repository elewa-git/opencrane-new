import { signal } from '@angular/core';
import { expect, it, vi } from 'vitest';

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { DirectDraftStore } from './draft.store';

const colleague = { memberId: 'bob', displayName: 'Bob' };
const other = { memberId: 'alex', displayName: 'Alex' };
const conversation = {
  conversationId: 'group', mode: 'group', participantIds: ['me', 'bob'],
  createdBy: 'me', createdAt: '2026-10-14T00:00:00Z',
} satisfies ChatConversation;

function _drafts()
{
  const controller = new AbortController();
  const context = {
    status: signal(''),
    signal: controller.signal,
    created: vi.fn<(id: string) => void>(),
    confirmed: vi.fn<(id: string) => Promise<void>>(),
    accessChanged: vi.fn<() => void>(),
  };
  return new DirectDraftStore(context);
}

function _protectsSelection()
{
  const store = _drafts();
  expect(store.colleague).not.toHaveProperty('set');
  expect(store.draft).not.toHaveProperty('set');
  expect(store.selectedPeople).not.toHaveProperty('set');
  expect(store.groupSnapshot).not.toHaveProperty('set');
  expect(store.audienceReviewed).not.toHaveProperty('set');
  store.selectColleague(colleague);
  store.reviewAudience();
  expect(store.audienceReviewed()).toBe(true);
  const snapshot = { groupId: 'group', name: 'Colleagues', position: 2, members: [other] };
  store.selectionChanged({ people: [other], snapshot });
  expect(store.selectedPeople()).toEqual([other]);
  expect(store.groupSnapshot()).toBe(snapshot);
  expect(store.colleague()).toBeUndefined();
  expect(store.audienceReviewed()).toBe(false);
}
it('invalidates an audience review when the recipient selection changes', _protectsSelection);

function _keepsDraftsApart()
{
  const drafts = _drafts();
  drafts.selectColleague(colleague);
  drafts.changeDraft('For Bob');
  drafts.remember('', undefined);
  drafts.forConversation(undefined);
  drafts.restore(conversation.conversationId);
  expect(drafts.draft()).toBe('');
  drafts.changeDraft('For the group');
  drafts.remember(conversation.conversationId, conversation);
  drafts.selectColleague(colleague);
  drafts.restore('');
  expect(drafts.draft()).toBe('For Bob');
  drafts.selectColleague(other);
  drafts.restore('');
  expect(drafts.draft()).toBe('');
  drafts.forConversation(undefined);
  drafts.restore(conversation.conversationId);
  expect(drafts.draft()).toBe('For the group');
}
it('restores only the draft for the current colleague or saved group', _keepsDraftsApart);

function _purgesPrivateDrafts()
{
  const drafts = _drafts();
  drafts.selectColleague(colleague);
  drafts.changeDraft('Private draft');
  drafts.remember('', undefined);
  drafts.discardSavedDrafts();
  drafts.clearAudience();
  drafts.clearText();
  expect(drafts.draft()).toBe('');
  expect(drafts.selectedPeople()).toEqual([]);
  expect(drafts.colleague()).toBeUndefined();
  drafts.selectColleague(colleague);
  drafts.restore('');
  expect(drafts.draft()).toBe('');
}
it('forgets both the visible and remembered drafts on access loss', _purgesPrivateDrafts);
