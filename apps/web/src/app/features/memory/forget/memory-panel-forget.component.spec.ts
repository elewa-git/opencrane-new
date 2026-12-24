import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryPanelComponent } from '../memory-panel.component';
import { dialogFixture } from '../../../../../test/support/dialog-fixture';
import { MemoryForgetComponent } from './memory-forget.component';
import {
  forgetInput as memoryForgetCommandSchema,
} from '@opencrane/protocol-memory-changes/forget';
import { memoryForgetResultSchema } from '@opencrane/protocol-memory-receipts';
import type {
  MemoryDetail,
  MemoryFact,
  MemoryScope,
} from '@opencrane/protocol-memory-reads/types';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { ChangeStatus } from '../../../../../state/memory/requests/memory-change.types';

const privateText = 'A private fact that must disappear.';
const savedFact: MemoryFact = { memoryId: 'fact-one', revision: 3, text: privateText,
  kind: 'fact', pinned: false, expiresAt: null, savedAt: '2026-10-02T10:00:00Z' };
const otherFact = { ...savedFact, memoryId: 'fact-two', text: 'Another saved fact.' };

function reply<Body>(status: number, body: Body): Response {
  return new Response(JSON.stringify(body), { status });
}

function scope(scopeKind: 'person' | 'group' | 'assistant_notes') {
  return { scopeId: 'scope', scopeKind, ownerId: 'member', canRead: true,
    audience: { kind: scopeKind, ownerId: 'member' } };
}

function receipt(cleanupStatus: string) {
  return { operation: 'forget', outcome: 'accepted', hidden: true, cleanupStatus,
    memoryId: 'fact-one', scopeId: 'scope', revision: 4, forgottenAt: '2026-10-04T09:20:00Z' };
}

function text(fixture: ComponentFixture<MemoryPanelComponent>): string {
  return fixtureElement(fixture).textContent ?? '';
}

function button(fixture: ComponentFixture<MemoryPanelComponent>, name: string): HTMLButtonElement {
  const buttons = fixtureElement(fixture).querySelectorAll<HTMLButtonElement>('button');
  const found = Array.from(buttons).find(buttonMatches.bind(null, name));
  if (!found) throw new Error(`Missing button: ${name}`);
  return found;
}

function buttonMatches(name: string, candidate: HTMLButtonElement): boolean {
  return candidate.textContent?.trim() === name;
}


interface ReviewOptions
{
  kind?: MemoryScope['scopeKind'];
  detail?: MemoryDetail;
  postReply?: Response | Promise<Response>;
  statusReply?: Response | Promise<Response>;
  listFacts?: MemoryFact[];
  reviewedDetail?: MemoryDetail;
}

const initialDetail: MemoryDetail = {
  scopeId: 'scope', fact: savedFact, sources: [], canForget: true,
};

/** Use real list and detail requests to open the selected review. */
async function openDetail(options: ReviewOptions = {})
{
  const kind = options.kind ?? 'person';
  const detail = options.detail ?? initialDetail;
  const postReply = options.postReply ?? reply(200, receipt('pending'));
  const statusReply = options.statusReply ?? reply(200, receipt('forgotten'));
  const listFacts = options.listFacts ?? [savedFact];
  const reviewedDetail = options.reviewedDetail;
  const posts: string[] = [];
  let detailReads = 0;
  let statusReads = 0;
  async function fetchReply(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = requestUrl(input);
    if (url.endsWith('/scopes')) return reply(200, { scopes: [scope(kind)] });
    if (url.includes('/facts?')) return reply(200, { scopeId: 'scope', facts: listFacts,
      returnedCount: listFacts.length, nextCursor: null });
    if (url.endsWith('/forget')) {
      posts.push(typeof init?.body === 'string' ? init.body : '');
      return postReply;
    }
    if (url.endsWith('/facts/fact-one')) {
      detailReads += 1;
      if (detailReads > 1 && reviewedDetail) return reply(200, reviewedDetail);
      return reply(200, detail);
    }
    if (url.endsWith('/facts/fact-two')) {
      return reply(200, { scopeId: 'scope', fact: otherFact, sources: [], canForget: true });
    }
    if (url.includes('/changes/')) {
      statusReads += 1;
      return statusReply;
    }
    throw new Error('Unexpected request');
  }
  vi.stubGlobal('fetch', vi.fn(fetchReply));
  TestBed.configureTestingModule({ imports: [MemoryPanelComponent] });
  const fixture = TestBed.createComponent(MemoryPanelComponent);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain(privateText);
  });
  const factButton = fixtureElement(fixture).querySelector<HTMLButtonElement>('button.fact');
  if (!factButton) throw new Error('Missing fact row');
  factButton.click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toMatch(/Revision|no longer available/);
  });
  function detailGets(): number { return detailReads; }
  function statusGets(): number { return statusReads; }
  return { fixture, posts, detailGets, statusGets };
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

const dialogs = dialogFixture();
beforeEach(dialogs.install);

function cleanupTest(): void {
  try {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  } finally {
    dialogs.restore();
  }
}
afterEach(cleanupTest);

function searchInput(fixture: ComponentFixture<MemoryPanelComponent>): HTMLInputElement {
  const input = fixtureElement(fixture).querySelector<HTMLInputElement>('input[type="search"]');
  if (!input) throw new Error('Missing search input');
  return input;
}

function expectFactHidden(fixture: ComponentFixture<MemoryPanelComponent>): void {
  expect(searchInput(fixture).value).not.toContain(privateText);
  expect(fixtureElement(fixture).querySelector('.results')?.textContent).not.toContain(privateText);
  const liveRegions = fixtureElement(fixture).querySelectorAll('[aria-live], [role="status"], [role="alert"]');
  for (const region of liveRegions) expect(region.textContent).not.toContain(privateText);
}

it.each([1280, 390])('clears searched fact text after acceptance at %spx', async width => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  const { fixture } = await openDetail();
  const input = searchInput(fixture);
  input.value = privateText;
  input.dispatchEvent(new Event('input'));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(searchInput(fixture).value).toBe(privateText);
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Hidden · cleanup pending');
  });
  const openDialog = fixtureElement(fixture).querySelector('dialog[open]');
  expect(openDialog).toBeNull();
  expectFactHidden(fixture);
});

it.each([1280, 390])('removes a fact after a forgotten detail at %spx', async width => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  const forgotten: MemoryDetail = { status: 'unavailable', scopeId: 'scope', memoryId: 'fact-one',
    revision: 4, reason: 'forgotten' };
  const { fixture } = await openDetail({
    postReply: reply(409, { outcome: 'conflict' }),
    statusReply: reply(200, receipt('forgotten')),
    listFacts: [savedFact],
    reviewedDetail: forgotten,
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Changed before you forgot it');
  });
  button(fixture, 'Review latest revision').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('no longer available');
  });
  expectFactHidden(fixture);
});

it('opens a fresh confirmation for a second fact and keeps the first outcome', async () => {
  const { fixture, posts } = await openDetail({
    postReply: reply(200, receipt('pending')),
    statusReply: reply(200, receipt('forgotten')),
    listFacts: [savedFact, otherFact],
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Hidden · cleanup pending');
  });
  const otherRow = fixtureElement(fixture).querySelectorAll<HTMLButtonElement>('button.fact')[0];
  if (!otherRow) throw new Error('Missing second fact row');
  otherRow.click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(button(fixture, 'Forget')).toBeTruthy();
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  expect(text(fixture)).toContain('Hidden · cleanup pending');
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => expect(posts).toHaveLength(2));
  const first = memoryForgetCommandSchema.parse(JSON.parse(posts[0] ?? '{}'));
  const second = memoryForgetCommandSchema.parse(JSON.parse(posts[1] ?? '{}'));
  expect(second.commandId).not.toBe(first.commandId);
});

it('allows only one status read while the first is in flight', async () => {
  let finishStatus: ((response: Response) => void) | undefined;
  const delayed = new Promise<Response>(resolve => { finishStatus = resolve; });
  const { fixture, statusGets } = await openDetail({
    postReply: reply(200, receipt('pending')),
    statusReply: delayed,
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Hidden · cleanup pending');
  });
  const check = button(fixture, 'Check status');
  check.click();
  fixture.detectChanges();
  expect(check.disabled).toBe(true);
  check.click();
  expect(statusGets()).toBe(1);
  finishStatus?.(reply(200, receipt('forgotten')));
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Forgotten');
  });
});

it('keeps Forgotten when an older pending status body arrives late', async () => {
  const { fixture } = await openDetail();
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Hidden · cleanup pending');
  });
  button(fixture, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Forgotten');
  });
  const dialog = fixture.debugElement.query(By.directive(MemoryForgetComponent));
  const forget = dialog.injector.get(MemoryForgetComponent);
  const body = memoryForgetResultSchema.parse(receipt('pending'));
  const late = { status: ChangeStatus.Checked, body } as const;
  forget['store']['apply'](late, forget.target());
  fixture.detectChanges();
  expect(text(fixture)).toContain('Forgotten');
  expect(text(fixture)).not.toContain('Hidden · cleanup pending');
});

it.each(['group', 'assistant_notes'] as const)('hides Forget in %s detail', async kind => {
  const { fixture } = await openDetail({ kind });
  expect(() => button(fixture, 'Forget')).toThrow();
});

it('hides Forget when detail is unavailable', async () => {
  const detail: MemoryDetail = { status: 'unavailable', scopeId: 'scope', memoryId: 'fact-one',
    revision: 4, reason: 'forgotten' };
  const { fixture } = await openDetail({ detail });
  expect(() => button(fixture, 'Forget')).toThrow();
});

it('reviews without fact text and Cancel sends no command', async () => {
  const { fixture, posts } = await openDetail();
  const opener = button(fixture, 'Forget');
  const visibleRects = opener.getClientRects();
  Object.defineProperty(visibleRects, 'length', { value: 1 });
  vi.spyOn(opener, 'getClientRects').mockReturnValue(visibleRects);
  opener.click();
  fixture.detectChanges();
  const sheet = fixtureElement(fixture).querySelector<HTMLElement>('oc-modal-sheet');
  if (!sheet) throw new Error('Missing review sheet');
  expect(sheet.textContent).toContain('Forget this fact from your memory?');
  expect(sheet.textContent).toContain('Only you lose it from memory.');
  expect(sheet.textContent).not.toContain(privateText);
  button(fixture, 'Cancel').click();
  fixture.detectChanges();
  expect(posts).toHaveLength(0);
  expect(document.activeElement?.textContent?.trim()).toBe('Forget');
});

it('posts once and removes all fact text on a pending receipt', async () => {
  const { fixture, posts } = await openDetail();
  const addressBefore = location.href;
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Hidden · cleanup pending');
  });
  expect(posts).toHaveLength(1);
  const payload = memoryForgetCommandSchema.parse(JSON.parse(posts[0] ?? '{}'));
  expect(payload.expectedRevision).toBe(3);
  expect(payload.commandId).toMatch(/^mem_[\da-f-]+$/);
  expect(text(fixture)).not.toContain(privateText);
  const liveRegion = fixtureElement(fixture).querySelector('[aria-live]');
  expect(liveRegion?.textContent).not.toContain(privateText);
  expect(location.href).toBe(addressBefore);
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
});

it('shows conflict and offers a detail read without another POST', async () => {
  const { fixture, posts, detailGets } = await openDetail({ postReply: reply(409, { outcome: 'conflict' }) });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Changed before you forgot it');
  });
  expect(posts).toHaveLength(1);
  button(fixture, 'Review latest revision').click();
  await vi.waitFor(() => expect(detailGets()).toBe(2));
  expect(posts).toHaveLength(1);
});

it('keeps a 503 outcome unknown and checks the same command only', async () => {
  const { fixture, posts } = await openDetail({ postReply: reply(503, { status: 'unavailable' }) });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Outcome unknown');
  });
  button(fixture, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Forgotten');
  });
  expect(posts).toHaveLength(1);
  expect(text(fixture)).not.toContain(privateText);
});

it.each([
  { outcome: 'unknown', message: 'Outcome unknown' },
  { outcome: 'conflict', message: 'Changed before you forgot it' },
])('handles a $outcome status without another POST', async status => {
  const statusReply = reply(200, { outcome: status.outcome });
  const { fixture, posts } = await openDetail({
    postReply: reply(503, { status: 'unavailable' }),
    statusReply,
  });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Outcome unknown');
  });
  button(fixture, 'Check status').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain(status.message);
  });
  expect(posts).toHaveLength(1);
});

it('keeps an accepted fact hidden when cleanup is unavailable', async () => {
  const { fixture } = await openDetail({ postReply: reply(200, receipt('unavailable')) });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Cleanup unavailable');
  });
  expect(text(fixture)).toContain('Stays hidden — it won’t reappear');
  expect(text(fixture)).not.toContain(privateText);
});

it('ignores a late accepted reply after access is revoked', async () => {
  let finishPost: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>(resolve => { finishPost = resolve; });
  const { fixture } = await openDetail({ postReply: pending });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  fixture.componentRef.setInput('accessDenied', true);
  fixture.detectChanges();
  finishPost?.(reply(200, receipt('pending')));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(text(fixture)).toContain('Access changed');
  expect(text(fixture)).not.toContain('Hidden · cleanup pending');
  expect(text(fixture)).not.toContain(privateText);
});

it('ignores a late reply after the requester changes', async () => {
  let finishPost: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>(resolve => { finishPost = resolve; });
  const { fixture } = await openDetail({ postReply: pending });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  fixture.componentRef.setInput('requesterId', 'another-requester');
  fixture.detectChanges();
  finishPost?.(reply(200, receipt('pending')));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(text(fixture)).not.toContain('Hidden · cleanup pending');
});

it.each([401, 403, 404])('clears memory when forget returns %s', async status => {
  const { fixture } = await openDetail({ postReply: reply(status, { status: 'refused' }) });
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(text(fixture)).toContain('Access changed');
  });
  expect(text(fixture)).not.toContain(privateText);
});

/** A receipt for an older revision cannot confirm the current removal. */
async function rejectEarlierRemoval()
{
  const oldReceipt = { ...receipt('forgotten'), revision: savedFact.revision };
  const result = await openDetail({ postReply: reply(200, oldReceipt) });
  const { fixture, posts } = result;
  button(fixture, 'Forget').click();
  fixture.detectChanges();
  button(fixture, 'Forget from your memory').click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(text(fixture)).toContain('Outcome unknown');
  expect(text(fixture)).not.toContain('Forgotten');
  button(fixture, 'Check status').click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(text(fixture)).toContain('Forgotten');
  expect(posts).toHaveLength(1);
}

it('checks the original command after receiving an old forget receipt', rejectEarlierRemoval);
