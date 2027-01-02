/** @file Drive the rendered direct chat when testing drafts, recipients and recovery. */
import type { ComponentFixture } from '@angular/core/testing';
import { assert, vi } from 'vitest';
import type { DirectChatComponent } from '../../../../src/app/features/conversations/direct/direct-chat.component';
import { fixtureElement as root } from '../../fixture-element';

/** Find the directory search box and fail if the picker is closed. */
export function searchField(fixture: ComponentFixture<DirectChatComponent>): HTMLInputElement
{
  const host = root(fixture);
  const field = host.querySelector<HTMLInputElement>('#colleague-search');
  if (!field)
    throw new Error('Expected colleague search');
  return field;
}

/** Require an editable message field before entering or checking a draft. */
export function messageField(fixture: ComponentFixture<DirectChatComponent>): HTMLTextAreaElement
{
  const host = root(fixture);
  const field = host.querySelector<HTMLTextAreaElement>('textarea');
  if (!field)
    throw new Error('Expected message field');
  return field;
}

/** Select a colleague and finish the review before composing a message. */
export async function chooseColleague(fixture: ComponentFixture<DirectChatComponent>, name: string)
{
  function hasName(button: Element): boolean
  {
    return Boolean(button.textContent?.includes(name));
  }
  const host = root(fixture);
  const choices = host.querySelectorAll('button.colleague-option');
  const options = Array.from(choices);
  const candidate = options.find(hasName);
  if (!(candidate instanceof HTMLButtonElement)) {
    throw new Error(`Expected ${name}; screen shows ${root(fixture).textContent}`);
  }
  candidate.click();
  fixture.detectChanges();
  await fixture.whenStable();
  const review = root(fixture);
  const useSelection = review.querySelector<HTMLButtonElement>('.finish-selection');
  if (!useSelection)
    throw new Error('Expected the recipient review action');
  useSelection.click();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** Submit the draft with Enter to exercise the keyboard path. */
export function enterMessage(fixture: ComponentFixture<DirectChatComponent>, value: string): void
{
  const field = messageField(fixture);
  field.focus();
  typeDraft(fixture, value);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  fixture.detectChanges();
}

/** Let the pending request finish and render the resulting conversation. */
export async function settle(fixture: ComponentFixture<DirectChatComponent>): Promise<void>
{
  function nextTask(resolve: () => void): void
  {
    setTimeout(resolve, 0);
  }
  await new Promise<void>(nextTask);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

/** Require the visible action by its rendered label. */
export function buttonNamed(fixture: ComponentFixture<DirectChatComponent>, text: string): HTMLButtonElement
{
  function hasText(button: HTMLButtonElement): boolean
  {
    return button.textContent?.trim() === text;
  }
  const host = root(fixture);
  const candidates = host.querySelectorAll<HTMLButtonElement>('button');
  const buttons = Array.from(candidates);
  const button = buttons.find(hasText);
  if (!button)
    throw new Error(`Expected button ${text}`);
  return button;
}

/** Edit the message without sending it. */
export function typeDraft(fixture: ComponentFixture<DirectChatComponent>, text: string): void
{
  const field = messageField(fixture);
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
}

/** Wait for a chat update to reach the rendered conversation. */
export async function waitForText(fixture: ComponentFixture<DirectChatComponent>, text: string): Promise<void>
{
  function showsText(): void
  {
    fixture.detectChanges();
    assert.include(root(fixture).textContent, text);
  }
  await vi.waitFor(showsText);
}

/** Look up a single element under the chat being exercised, even when two visits overlap. */
export function findControl<Control extends Element = Element>(
  fixture: ComponentFixture<DirectChatComponent>, selector: string,
): Control | null
{
  const host = root(fixture);
  return host.querySelector<Control>(selector);
}

/** Return the current rows so a test can check the effect of a list refresh. */
export function visibleRows(
  fixture: ComponentFixture<DirectChatComponent>, selector: string,
): NodeListOf<Element>
{
  const host = root(fixture);
  return host.querySelectorAll(selector);
}

/** Find a conversation or participant by the name shown on the screen. */
export function rowWithText<Row extends Element = Element>(
  host: HTMLElement, selector: string, text: string,
): Row | undefined
{
  const matches = host.querySelectorAll<Row>(selector);
  for (const row of matches)
  {
    if (row.textContent?.includes(text))
      return row;
  }
  return undefined;
}

/** Click an action as the person using the conversation would. */
export function clickButton(fixture: ComponentFixture<DirectChatComponent>, text: string): void
{
  const button = buttonNamed(fixture, text);
  button.click();
}

/** Switch from the current recipient to the picker, whether the message is sent or a draft. */
export function changeRecipient(fixture: ComponentFixture<DirectChatComponent>): void
{
  const button = findControl<HTMLButtonElement>(fixture, '.change-recipient');
  if (!button)
    throw new Error('Expected an action to choose another recipient');
  button.click();
  fixture.detectChanges();
}
