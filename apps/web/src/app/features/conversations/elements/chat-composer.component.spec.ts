import { fixtureElement } from '../../../../../test/support/fixture-element';
import { TestBed } from '@angular/core/testing';
import { ChatComposerComponent } from './chat-composer.component';

async function hidesDropStateWithoutAttach(mode: 'directMode' | 'teamSession' | 'reason') {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  const inputValue = mode === 'reason' ? 'Chat unavailable' : true;
  fixture.componentRef.setInput(mode, inputValue);
  fixture.componentRef.setInput('fileDrag', true);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  expect(root.querySelector('[aria-label="Attach"]')).toBeNull();
  expect(root.querySelector('.drop-label')).toBeNull();
  expect(root.querySelector('.file-drag')).toBeNull();
  expect(root.textContent).not.toContain('Drop files to add them');
}

it.each(['directMode', 'teamSession', 'reason'] as const)(
  'keeps drop controls out of the composer when Attach is unavailable: %s',
  hidesDropStateWithoutAttach,
);

it('sends on Enter, keeps Shift+Enter and IME composition, and swaps Send for Stop', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('draft', 'Hello');
  const sent: string[] = []; fixture.componentInstance.submitted.subscribe(text => sent.push(text));
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const field = root.querySelector('textarea')!;
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
  expect(sent).toEqual([]);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(sent).toEqual(['Hello']);
  fixture.componentRef.setInput('working', true); await fixture.whenStable();
  expect(root.querySelector('[type=submit]')).toBeNull();
  expect(root.textContent).toContain('Stop');
  expect(root.querySelector('[aria-label="Participants"]')).toBeNull();
});

it('chooses an upload from the attach menu', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  root.querySelector<HTMLButtonElement>('[aria-label="Attach"]')!.click();
  await fixture.whenStable();
  const upload = [...root.querySelectorAll('button')].find(button => button.textContent?.includes('Upload from computer'))!;
  expect(upload.textContent).not.toContain('Coming soon');
  const chooser = root.querySelector<HTMLInputElement>('input[type=file]');
  expect(chooser).not.toBeNull();
  const clicked = vi.spyOn(chooser!, 'click'); upload.click();
  expect(clicked).toHaveBeenCalledOnce();
});

it('keeps file selection disabled while a message is queued for retry', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('queued', true);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  root.querySelector<HTMLButtonElement>('[aria-label="Attach"]')!.click();
  await fixture.whenStable();
  expect([...root.querySelectorAll('button')].find(button => button.textContent?.includes('Upload from computer'))!.disabled).toBe(true);
});

it('keeps typing available while an attachment uploads and waits on Enter', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('draft', 'Read this');
  fixture.componentRef.setInput('busy', true);
  fixture.componentRef.setInput('waitingForFiles', 'Uploading attachments…');
  const sent: string[] = [];
  fixture.componentInstance.submitted.subscribe(text => sent.push(text));
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const field = root.querySelector('textarea')!;
  expect(field.readOnly).toBe(false);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(sent).toEqual([]);
  expect(root.textContent).toContain('Uploading attachments…');
});

it('locks a direct-chat draft during a pending send', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('directMode', true);
  fixture.componentRef.setInput('draft', 'First message');
  fixture.componentRef.setInput('busy', true);
  await fixture.whenStable();
  const value = fixtureElement(fixture);
  const field = value.querySelector('textarea');
  expect(field?.readOnly).toBe(true);
});

it('waits for files on Enter even when a message is not busy', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('draft', 'Read this');
  fixture.componentRef.setInput('waitingForFiles', 'Preparing files…');
  const sent: string[] = [];
  function recordSubmission(text: string): void { sent.push(text); }
  fixture.componentInstance.submitted.subscribe(recordSubmission);
  await fixture.whenStable();
  const value = fixtureElement(fixture);
  const field = value.querySelector('textarea');
  expect(field?.readOnly).toBe(false);
  field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(sent).toEqual([]);
});

it('sends a ready file without text and lets a refused file be removed', async () => {
  const fixture = TestBed.createComponent(ChatComposerComponent);
  fixture.componentRef.setInput('attachments', [
    { key: 'ready', name: 'notes.txt', fileId: 'file', progress: 100, state: 'ready' },
    { key: 'refused', name: 'unsafe.pdf', progress: 100, state: 'failed',
      error: 'File refused: malware detected.' },
  ]);
  const sent: string[] = [];
  const removed: string[] = [];
  fixture.componentInstance.submitted.subscribe(text => sent.push(text));
  fixture.componentInstance.attachmentRemoved.subscribe(key => removed.push(key));
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  root.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click();
  expect(sent).toEqual(['']);
  expect(root.textContent).toContain('File refused: malware detected.');
  root.querySelector<HTMLButtonElement>('[aria-label="Remove unsafe.pdf"]')!.click();
  expect(removed).toEqual(['refused']);
});

/** Keep the notice local to the composer even after closing the attachment menu. */
async function dismissAttachmentMenu(): Promise<void>
{
  const fixture = TestBed.createComponent(ChatComposerComponent);
  await fixture.whenStable();
  const root = fixtureElement(fixture);
  const trigger = root.querySelector<HTMLButtonElement>('#attach-toggle');
  if (!trigger)
    throw new Error('Missing attachment toggle');

  trigger.click();
  await fixture.whenStable();
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  const files = root.querySelector<HTMLButtonElement>('#attach-menu button:last-of-type');
  if (!files)
    throw new Error('Missing workspace files button');

  files.focus();
  files.click();
  await fixture.whenStable();
  const message = 'Workspace file attachments are not available yet.';
  expect(root.querySelector('[role="status"].notice')?.textContent).toBe(message);
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  files.dispatchEvent(escape);
  await fixture.whenStable();
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('#attach-menu')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(root.querySelector('[role="status"].notice')?.textContent).toBe(message);

  fixture.destroy();
  const next = TestBed.createComponent(ChatComposerComponent);
  await next.whenStable();
  expect(fixtureElement(next).querySelector('[role="status"].notice')).toBeNull();
}

it('returns to Attach on Escape and keeps the notice in this composer', dismissAttachmentMenu);
