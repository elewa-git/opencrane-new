/** @file Name messages and participants and guide keyboard focus in human conversations. */

import type { ElementRef } from '@angular/core';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { DialogKey } from '../../../../elements/dialogs/overlay/dialog-key';
import { ConversationMode } from '../../../../../../state/conversations/list/conversation-list.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import {
  directColleagueById, otherParticipant,
} from '../../../../../../state/conversations/direct/participants/colleague-lookup';
import type { Colleague } from '../../../../../../state/conversations/direct/recipients/recipient-picker.types';
import { phoneMaxWidth } from '../../../../../../state/viewport';

const directTitle = 'Direct conversation';
const groupTitle = 'Group conversation';
const unnamedMember = 'Group member';
const emptyMessage = '';

/** Find the currently focused control before wrapping keyboard navigation. */
function isFocusedControl(activeElement: Element | null, control: HTMLElement): boolean
{
  return control === activeElement;
}

/** Keep Tab and Shift+Tab inside the participant panel when it acts as a dialog. */
export function trapDirectDialogFocus(
  panel: HTMLElement, event: KeyboardEvent, enabled: boolean,
): void
{
  if (!enabled || event.key !== DialogKey.Tab)
    return;
  const controls = panel.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]',
  );
  const focusableControls = Array.from(controls);
  const first = focusableControls[0];
  const last = focusableControls.at(-1);
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  const activeIndex = focusableControls.findIndex(isFocusedControl.bind(
    null, document.activeElement));
  if (event.shiftKey && activeIndex <= 0) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey
    && (activeIndex === focusableControls.length - 1 || activeIndex === -1)) {
    event.preventDefault();
    first.focus();
  }
}

/** Announce a new message only when another person wrote it. */
export function directReceivedMessageNotice(
  row: ChatRow, memberId: string, conversation: ChatConversation | undefined,
  colleague: Colleague | undefined, colleagues: Colleague[],
): string | undefined
{
  if (row.type !== ConversationEvent.Posted || directIsOwnMessage(row, memberId))
    return undefined;
  const authorName = conversation?.mode === ConversationMode.Group
    ? groupAuthorName(row, memberId, colleagues)
    : directRecipientName(colleague);
  return `New message from ${authorName}`;
}

/** Display text only from saved human messages with readable text. */
export function directMessageText(row: ChatRow): string
{
  if (row.type !== ConversationEvent.Posted)
    return '';
  return typeof row.data['text'] === 'string' ? row.data['text'] : emptyMessage;
}

/** Compare the stored author with the member signed in to this visit. */
export function directIsOwnMessage(row: ChatRow, memberId: string): boolean
{
  return row.type === ConversationEvent.Posted && row.data['authorId'] === memberId;
}

/** Label the current member separately from their colleague. */
export function directAuthorName(row: ChatRow, memberId: string, recipientName: string): string
{
  if (directIsOwnMessage(row, memberId))
    return 'You';
  return recipientName;
}

/** Show the selected name and fall back to the member id when it is missing. */
export function directRecipientName(
  colleague: { memberId: string; displayName: string | null } | undefined,
): string
{
  if (!colleague)
    return '';
  return colleague.displayName?.trim() || colleague.memberId;
}

/** Prefer a saved group title in the heading and use the recipient for a new chat. */
export function directConversationHeaderTitle(
  conversation: ChatConversation | undefined, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
  recipient: { memberId: string; displayName: string | null } | undefined,
): string
{
  if (!conversation)
    return directRecipientName(recipient);
  if (conversation.mode === ConversationMode.Group && conversation.title?.trim()) {
    return conversation.title.trim();
  }
  return directConversationTitle(conversation, memberId, colleagues);
}

/** Explain which pending change needs attention before leaving the chat. */
export function directPendingNavigationTitle(
  archiveCommandId: string, participantChangeUnsettled: boolean, composerBusy: boolean,
): string | null
{
  if (archiveCommandId)
    return 'Check the archive change before leaving this chat.';
  if (participantChangeUnsettled) {
    return 'Check the participant change before leaving this chat.';
  }
  if (composerBusy)
    return 'Wait until this message is confirmed.';
  return null;
}

/** Let the member read older messages without pulling the view down. */
export function isDirectTranscriptNearNewest(transcript: HTMLElement): boolean
{
  const remaining = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
  return remaining < 80;
}

/** Match the mobile participants panel when deciding whether to keep focus inside it. */
export function phoneParticipantPicker(): boolean
{
  return window.innerWidth <= phoneMaxWidth;
}

/** Focus the participant heading on entry and the opener on return after the next render. */
export function focusParticipantControl(control: () => ElementRef<HTMLElement> | undefined): void
{
  const element = control()?.nativeElement;
  element?.focus();
}

/** Focus the message input only while the composer is still present. */
export function focusDirectComposer(host: HTMLElement | undefined): void
{
  if (!host)
    return;
  const field = host.querySelector('textarea');
  if (field instanceof HTMLTextAreaElement)
    field.focus();
}

/** Look up the stored author among the colleagues visible in this visit. */
export function groupAuthorName(
  row: ChatRow, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
): string
{
  if (row.type !== ConversationEvent.Posted)
    return '';
  if (row.data['authorId'] === memberId)
    return 'You';
  const authorId = row.data['authorId'];
  if (typeof authorId !== 'string')
    return 'Unknown person';
  const author = directColleagueById(colleagues, authorId);
  return author?.displayName?.trim() || authorId;
}

/** Show valid message times in UTC and leave an invalid time blank. */
export function formatDirectTime(value: string): string
{
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  }).format(date);
}

/** Take one initial from each of the first two words of a name. */
export function directInitials(value: string): string
{
  const trimmed = value.trim();
  const words = trimmed.split(/\s+/u);
  const letters: string[] = [];
  const firstWords = words.slice(0, 2);
  for (const word of firstWords) {
    const first = word[0];
    if (first)
      letters.push(first.toUpperCase());
  }
  return letters.join('');
}

/** Name a list entry from the other people in the conversation. */
export function directConversationTitle(
  conversation: ChatConversation, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
): string
{
  if (conversation.mode === ConversationMode.Group) {
    const names: string[] = [];
    for (const participantId of conversation.participantIds) {
      if (participantId === memberId)
        continue;
      const colleague = directColleagueById(colleagues, participantId);
      names.push(colleague?.displayName?.trim() || unnamedMember);
    }
    return names.join(', ') || groupTitle;
  }
  if (conversation.mode !== ConversationMode.Colleague)
    return '';
  const otherId = otherParticipant(conversation.participantIds, memberId);
  if (!otherId)
    return directTitle;
  const colleague = directColleagueById(colleagues, otherId);
  return colleague?.displayName?.trim() || conversation.title || directTitle;
}

/** Wait for the text to settle and check the selection again before scrolling. */
export async function scrollDirectTranscript(
  transcript: HTMLElement, shouldScroll: () => boolean,
): Promise<void>
{
  try {
    // Wait for the fonts and the next frame, because they can change message heights.
    await document.fonts?.ready;
    await nextFrame();
    if (shouldScroll())
      transcript.scrollTop = transcript.scrollHeight;
  } catch (error) {
    console.warn('The latest message could not be brought into view.', error);
  }
}

/** Let the browser update the transcript height before scrolling. */
function nextFrame(): Promise<void>
{
  /** Wait for the next animation frame without changing the document. */
  function requestFrame(resolve: () => void): void
  {
    requestAnimationFrame(resolve);
  }
  return new Promise<void>(requestFrame);
}
