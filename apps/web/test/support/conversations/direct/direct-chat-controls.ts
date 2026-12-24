import type { ComponentFixture } from '@angular/core/testing';
import { assert, vi } from 'vitest';
import type { DirectChatComponent } from '../../../../src/app/features/conversations/direct/direct-chat.component';

import { fixtureElement as root } from '../../fixture-element';

export function searchField(fixture: ComponentFixture<DirectChatComponent>): HTMLInputElement
{
  const host = root(fixture);
  const field = host.querySelector<HTMLInputElement>('#colleague-search');
  if (!field)
    throw new Error('Expected colleague search');
  return field;
}

export function messageField(fixture: ComponentFixture<DirectChatComponent>): HTMLTextAreaElement
{
  const host = root(fixture);
  const field = host.querySelector<HTMLTextAreaElement>('textarea');
  if (!field)
    throw new Error('Expected message field');
  return field;
}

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

export function enterMessage(fixture: ComponentFixture<DirectChatComponent>, value: string): void
{
  const field = messageField(fixture);
  field.focus();
  typeDraft(fixture, value);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  fixture.detectChanges();
}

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

export function typeDraft(fixture: ComponentFixture<DirectChatComponent>, text: string): void
{
  const field = messageField(fixture);
  field.value = text;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
}

export async function waitForText(fixture: ComponentFixture<DirectChatComponent>, text: string): Promise<void>
{
  function showsText(): void
  {
    fixture.detectChanges();
    assert.include(root(fixture).textContent, text);
  }
  await vi.waitFor(showsText);
}
