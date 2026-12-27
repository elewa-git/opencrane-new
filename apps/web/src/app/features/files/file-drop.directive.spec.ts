import { assert } from 'vitest';
import type { WorkspaceReadReply } from '../../../../test/support/conversations/workspace/workspace-capture.types';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { savedFileReceipt } from '../../../../test/support/conversations/workspace-message';
import { emptyApprovalPage, mountWorkspaceFixture } from '../../../../test/support/conversations/workspace/workspace-fixture';

const requests: { request: XMLHttpRequest; file: File }[] = [];
const uploadKeys: string[] = [];
const conversation: ChatConversation = {
  conversationId: 'chat', createdBy: 'me', assistantId: 'assistant',
  createdAt: '2026-10-04T10:00:00Z', mode: 'agent_session',
};

afterEach(function restoreBrowser() {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  requests.length = 0;
  uploadKeys.length = 0;
  history.replaceState({}, '', '/');
});

function fetchWorkspace(rows: ChatRow[], input: RequestInfo | URL) {
  const path = input instanceof Request ? input.url : String(input);
  if (path.endsWith('/approvals'))
    return Promise.resolve(emptyApprovalPage());
  let body: WorkspaceReadReply | Record<string, never> = {};
  if (path === '/auth/me') body = { authenticated: true, user: { name: 'Alex' } };
  if (path === '/api/chat') body = { memberId: 'me', assistantId: 'assistant' };
  if (path === '/api/conversations') body = { rows: [conversation] };
  if (path.includes('/messages')) {
    body = { rows, position: rows.length, generation: 1, computerState: 'ready' };
  }
  return Promise.resolve(new Response(JSON.stringify(body)));
}

async function renderWorkspace(width = 1280, rows: ChatRow[] = []) {
  vi.stubGlobal('innerWidth', width);
  function ignoreRequest() {}
  function captureRequest(this: XMLHttpRequest, file: Parameters<XMLHttpRequest['send']>[0])
  {
    if (!(file instanceof File))
      throw new Error('Expected a file upload');
    requests.push({ request: this, file });
  }
  function captureHeader(name: string, value: string) {
    if (name === 'Idempotency-Key') uploadKeys.push(value);
  }
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(ignoreRequest);
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(captureRequest);
  vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation(captureHeader);
  const { fixture, root } = await mountWorkspaceFixture(fetchWorkspace.bind(null, rows));
  function expectReady() {
    expect(root.querySelector('[aria-label="Attach"]')).not.toBeNull();
  }
  await vi.waitFor(expectReady);
  return { fixture, root };
}

async function showsSavedWarning(width: number) {
  const time = '2026-10-04T10:00:00Z';
  const data = {
    conversationId: 'chat', uploadedBy: 'me', name: 'minutes.txt', size: 8, mime: 'text/plain',
  };
  const rows: ChatRow[] = [
    { id: 'first', position: 1, type: 'file.uploaded', time,
      data: { ...data, fileId: 'first', scanWarning: 'outdated' } },
    { id: 'second', position: 2, type: 'file.uploaded', time,
      data: { ...data, fileId: 'second' } },
    { id: 'sent', position: 3, type: 'message.posted', time,
      data: { text: 'Compare these', authorId: 'me', attachmentIds: ['first', 'second'] } },
  ];
  const { root } = await renderWorkspace(width, rows);
  expect(root.textContent).not.toContain('Approval status unavailable');
  const warning = 'Scanned with an outdated virus list.';
  const cards = root.querySelectorAll('.file-card');
  expect(cards).toHaveLength(2);
  expect(cards[0]?.querySelector('a')?.href).toContain('first');
  expect(cards[0]?.textContent).toContain(warning);
  expect(cards[1]?.textContent).not.toContain(warning);
  if (width === 1280) {
    const files = root.querySelectorAll('.desktop-panel .panel-file');
    expect(files[0]?.textContent).toContain(warning);
    expect(files[1]?.textContent).not.toContain(warning);
  }
  expect(requests).toHaveLength(0);
}
it.each([1280, 390])('keeps a saved warning with the correct file after reload at %i px',
  showsSavedWarning);

function drag(target: Element, type: string, files: File[] = [], nonFileType = 'text/plain') {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const types = files.length ? ['Files'] : [nonFileType];
  Object.defineProperty(event, 'dataTransfer', { value: { files, types } });
  target.dispatchEvent(event);
  return event;
}

function finishUpload(index: number, status = 201) {
  const request = requests[index]!.request;
  Object.defineProperty(request, 'status', { configurable: true, value: status });
  const receipt = savedFileReceipt(`file-${index}`, index + 1);
  const responseText = JSON.stringify(receipt);
  Object.defineProperty(request, 'responseText', { value: responseText });
  request.dispatchEvent(new Event('load'));
}

async function uploadsAttachedAndDroppedFiles() {
  const { fixture, root } = await renderWorkspace();
  const file = new File([''], 'notes.txt');
  const chooser = root.querySelector<HTMLInputElement>('input[type=file]')!;
  Object.defineProperty(chooser, 'files', { value: [file] });
  chooser.dispatchEvent(new Event('change'));
  function expectAttached() {
    expect(requests).toHaveLength(1);
    expect(requests[0]?.file).toBe(file);
  }
  await vi.waitFor(expectAttached);
  finishUpload(0, 503);
  function expectRefusal() {
    fixture.detectChanges();
    expect(root.textContent).toContain('Upload unavailable');
  }
  await vi.waitFor(expectRefusal);
  drag(root.querySelector('.transcript')!, 'drop', [file]);
  function expectDropped() {
    expect(requests).toHaveLength(2);
    expect(requests[1]?.file).toBe(file);
  }
  await vi.waitFor(expectDropped);
  finishUpload(1);
  await fixture.whenStable();
}
it('sends attached and dropped files through the same upload request', uploadsAttachedAndDroppedFiles);

async function removesFileWhileConversationCreationWaits() {
  const { fixture, root } = await renderWorkspace();
  const chat = fixture.componentInstance['chat'];
  chat.newSession();
  let finishCreation: (() => void) | undefined;
  const creation = new Promise<void>(resolve => { finishCreation = resolve; });
  Object.defineProperty(chat, 'ensureConversation', { value: () => creation });
  const file = new File(['note'], 'cancelled.txt');
  const uploading = chat.upload(file);
  fixture.detectChanges();
  const remove = root.querySelector<HTMLButtonElement>('[aria-label="Remove cancelled.txt"]');
  expect(remove).not.toBeNull();
  remove?.click();
  finishCreation?.();
  await uploading;
  fixture.detectChanges();
  expect(requests).toHaveLength(0);
  expect(chat.uploadBatch.readyIds()).toEqual([]);
  expect(root.textContent).not.toContain('cancelled.txt');
}
it('does not upload a removed file after conversation creation finishes',
  removesFileWhileConversationCreationWaits);

async function ignoresFailureAfterActiveFileWasRemoved() {
  const { fixture, root } = await renderWorkspace();
  const chat = fixture.componentInstance['chat'];
  const file = new File(['contents'], 'removed-active.txt');
  const uploading = chat.upload(file);
  function expectActiveRequest() { expect(requests).toHaveLength(1); }
  await vi.waitFor(expectActiveRequest);
  const abort = vi.spyOn(chat.uploadBatch.transfer!, 'abort').mockImplementation(() => {});
  root.querySelector<HTMLButtonElement>('[aria-label="Remove removed-active.txt"]')?.click();
  finishUpload(0, 503);
  await uploading;
  expect(abort).toHaveBeenCalledOnce();
  expect(chat.uploadBatch.failures()).toEqual([]);
  expect(chat.uploadBatch.chips()).toEqual([]);
}
it('does not restore a removed file after its active upload fails',
  ignoresFailureAfterActiveFileWasRemoved);

async function ignoresCompletionAfterActiveFileWasRemoved() {
  const { fixture, root } = await renderWorkspace();
  const chat = fixture.componentInstance['chat'];
  const file = new File(['contents'], 'removed-complete.txt');
  const confirmed = vi.spyOn(chat.uploadBatch, 'confirmed');
  const uploading = chat.upload(file);
  function expectActiveRequest() { expect(requests).toHaveLength(1); }
  await vi.waitFor(expectActiveRequest);
  const abort = vi.spyOn(chat.uploadBatch.transfer!, 'abort').mockImplementation(() => {});
  root.querySelector<HTMLButtonElement>('[aria-label="Remove removed-complete.txt"]')?.click();
  finishUpload(0);
  await uploading;
  expect(abort).toHaveBeenCalledOnce();
  expect(confirmed).not.toHaveBeenCalled();
  expect(chat.uploadBatch.pendingDelivery()).toBe('');
  expect(chat.uploadBatch.readyIds()).toEqual([]);
}
it('does not mark a removed file ready after its active upload completes',
  ignoresCompletionAfterActiveFileWasRemoved);

async function uploadsInOrderWithErrors() {
  const { fixture, root } = await renderWorkspace();
  const oversized = new File([''], 'large.txt');
  Object.defineProperty(oversized, 'size', { value: 20 * 1024 * 1024 + 1 });
  const unsupported = new File([''], 'unsupported.txt');
  const valid = new File([''], 'valid.txt');
  drag(root.querySelector('.transcript')!, 'drop', [oversized, unsupported, valid]);
  function expectSecondFile() {
    expect(requests).toHaveLength(1);
    expect(requests[0]?.file).toBe(unsupported);
  }
  await vi.waitFor(expectSecondFile);
  expect(root.querySelectorAll('.attachment-chip')).toHaveLength(3);
  expect(root.textContent).toContain('Waiting to upload…');
  finishUpload(0, 415);
  function expectThirdFile() {
    expect(requests).toHaveLength(2);
    expect(requests[1]?.file).toBe(valid);
  }
  await vi.waitFor(expectThirdFile);
  finishUpload(1);
  await fixture.whenStable();
  expect(root.textContent).toContain('File too large. Maximum size is 20 MiB.');
  expect(root.textContent).toContain('File type is unsupported or does not match its contents.');
  function isRetryButton(button: HTMLButtonElement): boolean {
    return button.textContent?.trim() === 'Retry upload';
  }
  const chipButtons = [...root.querySelectorAll<HTMLButtonElement>('.upload-status button')];
  const retryButtons = chipButtons.filter(isRetryButton);
  expect(retryButtons).toHaveLength(2);
  function expectRetryAvailable() {
    fixture.detectChanges();
    expect(retryButtons[1]?.disabled).toBe(false);
  }
  await vi.waitFor(expectRetryAvailable);
  await vi.waitFor(() => expect(fixture.componentInstance['chat'].uploadBatch.uploading())
    .toBe(false));
  await fixture.whenStable();
  retryButtons[1]!.click();
  function expectRetry() {
    expect(requests).toHaveLength(3);
    expect(requests[2]?.file).toBe(unsupported);
  }
  await vi.waitFor(expectRetry);
  expect(uploadKeys[2]).toBe(uploadKeys[0]);
  finishUpload(2);
  await fixture.whenStable();
  expect(root.textContent).not.toContain('File type is unsupported');
  expect(root.textContent).toContain('File too large');
}
it('uploads every file in order and keeps each refused file available for retry',
  uploadsInOrderWithErrors);

async function ignoresOtherDrops() {
  const { fixture, root } = await renderWorkspace();
  const transcript = root.querySelector('.transcript')!;
  expect(drag(transcript, 'drop').defaultPrevented).toBe(false);
  expect(drag(transcript, 'drop', [], 'text/uri-list').defaultPrevented).toBe(false);
  const file = new File([''], 'notes.txt');
  const outside = root.querySelector('nav')!;
  expect(drag(outside, 'dragover', [file]).defaultPrevented).toBe(true);
  expect(drag(outside, 'drop', [file]).defaultPrevented).toBe(true);
  await fixture.whenStable();
  expect(requests).toHaveLength(0);
  expect(root.textContent).not.toContain('Drop files to add them');
}
it('ignores text drops and prevents files outside the chat from opening', ignoresOtherDrops);

async function highlightsFileDrag() {
  const { fixture, root } = await renderWorkspace();
  const transcript = root.querySelector('.transcript')!;
  const composer = root.querySelector('.composer')!;
  const file = new File([''], 'notes.txt');
  drag(transcript, 'dragenter', [file]);
  drag(transcript.querySelector('.transcript-inner')!, 'dragenter', [file]);
  drag(transcript, 'dragleave', [file]);
  await fixture.whenStable();
  expect(composer.classList.contains('file-drag')).toBe(true);
  const label = composer.querySelector('[aria-live="polite"]');
  expect(label?.textContent).toContain('Drop files to add them');
  drag(root.querySelector('nav')!, 'dragover', [file]);
  await fixture.whenStable();
  expect(composer.classList.contains('file-drag')).toBe(false);
  drag(composer, 'dragover', [file]);
  drag(composer, 'drop', [file]);
  function expectUpload() {
    expect(requests).toHaveLength(1);
  }
  await vi.waitFor(expectUpload);
  finishUpload(0);
  await fixture.whenStable();
  expect(composer.classList.contains('file-drag')).toBe(false);
}
it('announces file drags, keeps the highlight across children and accepts composer drops',
  highlightsFileDrag);

async function keepsPhoneAttachments() {
  const { fixture, root } = await renderWorkspace(390);
  const transcript = root.querySelector('.transcript')!;
  const file = new File([''], 'notes.txt');
  drag(transcript, 'dragenter', [file]);
  drag(transcript, 'drop', [file]);
  await fixture.whenStable();
  expect(requests).toHaveLength(0);
  expect(root.textContent).not.toContain('Drop files to add them');
  expect(root.querySelector('[aria-label="Attach"]')).not.toBeNull();
}
it('keeps Attach on phone layouts without accepting file drops', keepsPhoneAttachments);

async function cancelsDragWhenLayoutChanges()
{
  const { fixture, root } = await renderWorkspace(701);
  const composer = root.querySelector('.composer');
  if (!composer)
    throw new Error('Missing composer');
  const files = [new File([''], 'notes.txt')];
  drag(composer, 'dragenter', files);
  await fixture.whenStable();
  const highlighted = composer.classList.contains('file-drag');
  assert.isTrue(highlighted);

  vi.stubGlobal('innerWidth', 700);
  window.dispatchEvent(new Event('resize'));
  await fixture.whenStable();
  const cancelled = composer.classList.contains('file-drag');
  assert.isFalse(cancelled);
  drag(composer, 'drop', files);
  await fixture.whenStable();
  assert.isEmpty(requests);

  vi.stubGlobal('innerWidth', 701);
  window.dispatchEvent(new Event('resize'));
  drag(composer, 'dragenter', files);
  window.dispatchEvent(new Event('blur'));
  await fixture.whenStable();
  const afterBlur = composer.classList.contains('file-drag');
  assert.isFalse(afterBlur);
}

it('cancels a desktop drag on blur or when the layout reaches phone width',
  cancelsDragWhenLayoutChanges);
