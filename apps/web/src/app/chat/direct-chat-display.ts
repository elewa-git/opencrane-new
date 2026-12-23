import type { ElementRef } from '@angular/core';
import type { ChatConversation, ChatRow } from '@opencrane/protocol';
import {
  directColleagueById, otherParticipant,
} from '../../../state/conversations/direct/colleague-lookup';
import type { Colleague } from '../../../state/conversations/recipient-picker.types';

function isFocusedControl(activeElement: Element | null, control: HTMLElement): boolean {
  return control === activeElement;
}

export function trapDirectDialogFocus(
  panel: HTMLElement, event: KeyboardEvent, enabled: boolean,
): void {
  if (!enabled || event.key !== 'Tab') return;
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

export function directReceivedMessageNotice(
  row: ChatRow, memberId: string, conversation: ChatConversation | undefined,
  colleague: Colleague | undefined, colleagues: Colleague[],
): string | undefined {
  if (row.type !== 'message.posted' || directIsOwnMessage(row, memberId)) return undefined;
  const authorName = conversation?.mode === 'group'
    ? groupAuthorName(row, memberId, colleagues)
    : directRecipientName(colleague);
  return `New message from ${authorName}`;
}

export function directMessageText(row: ChatRow): string {
  if (row.type !== 'message.posted') return '';
  return typeof row.data['text'] === 'string' ? row.data['text'] : '';
}

export function directIsOwnMessage(row: ChatRow, memberId: string): boolean {
  return row.type === 'message.posted' && row.data['authorId'] === memberId;
}

export function directAuthorName(row: ChatRow, memberId: string, recipientName: string): string {
  if (directIsOwnMessage(row, memberId)) return 'You';
  return recipientName;
}

export function directRecipientName(
  colleague: { memberId: string; displayName: string | null } | undefined,
): string {
  if (!colleague) return '';
  return colleague.displayName?.trim() || colleague.memberId;
}

export function directConversationHeaderTitle(
  conversation: ChatConversation | undefined, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
  recipient: { memberId: string; displayName: string | null } | undefined,
): string {
  if (!conversation) return directRecipientName(recipient);
  if (conversation.mode === 'group' && conversation.title?.trim()) {
    return conversation.title.trim();
  }
  return directConversationTitle(conversation, memberId, colleagues);
}

export function directPendingNavigationTitle(
  archiveCommandId: string, participantChangeUnsettled: boolean, composerBusy: boolean,
): string | null {
  if (archiveCommandId) return 'Check the archive change before leaving this chat.';
  if (participantChangeUnsettled) {
    return 'Check the participant change before leaving this chat.';
  }
  if (composerBusy) return 'Wait until this message is confirmed.';
  return null;
}

export function isDirectTranscriptNearNewest(transcript: HTMLElement): boolean {
  const remaining = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight;
  return remaining < 80;
}

/** Match the mobile participants panel when deciding whether to keep focus inside it. */
export function phoneParticipantPicker(): boolean
{
  return window.innerWidth <= 700;
}

/** Focus the participant heading on entry and the opener on return after the next render. */
export function focusParticipantControl(control: () => ElementRef<HTMLElement> | undefined): void
{
  control()?.nativeElement.focus();
}

export function focusDirectComposer(host: HTMLElement | undefined): void {
  if (!host) return;
  const field = host.querySelector('textarea');
  if (field instanceof HTMLTextAreaElement) field.focus();
}

export function groupAuthorName(
  row: ChatRow, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
): string {
  if (row.type !== 'message.posted') return '';
  if (row.data['authorId'] === memberId) return 'You';
  const authorId = row.data['authorId'];
  if (typeof authorId !== 'string') return 'Unknown person';
  const author = directColleagueById(colleagues, authorId);
  return author?.displayName?.trim() || authorId;
}

export function formatDirectTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
  }).format(date);
}

export function directInitials(value: string): string {
  const trimmed = value.trim();
  const words = trimmed.split(/\s+/u);
  const letters: string[] = [];
  const firstWords = words.slice(0, 2);
  for (const word of firstWords) {
    const first = word[0];
    if (first) letters.push(first.toUpperCase());
  }
  return letters.join('');
}

export function directConversationTitle(
  conversation: ChatConversation, memberId: string,
  colleagues: { memberId: string; displayName: string | null }[],
): string {
  if (conversation.mode === 'group') {
    const names: string[] = [];
    for (const participantId of conversation.participantIds) {
      if (participantId === memberId) continue;
      const colleague = directColleagueById(colleagues, participantId);
      names.push(colleague?.displayName?.trim() || 'Group member');
    }
    return names.join(', ') || 'Group conversation';
  }
  if (conversation.mode !== 'direct') return '';
  const otherId = otherParticipant(conversation.participantIds, memberId);
  if (!otherId) return 'Direct conversation';
  const colleague = directColleagueById(colleagues, otherId);
  return colleague?.displayName?.trim() || conversation.title || 'Direct conversation';
}

export async function scrollDirectTranscript(
  transcript: HTMLElement, shouldScroll: () => boolean,
): Promise<void> {
  try {
    // Wait for the fonts and the next frame, because they can change message heights.
    await document.fonts?.ready;
    await nextFrame();
    if (shouldScroll()) transcript.scrollTop = transcript.scrollHeight;
  } catch (error) {
    console.warn('The latest message could not be brought into view.', error);
  }
}

function nextFrame(): Promise<void> {
  function requestFrame(resolve: () => void): void {
    requestAnimationFrame(resolve);
  }
  return new Promise<void>(requestFrame);
}
