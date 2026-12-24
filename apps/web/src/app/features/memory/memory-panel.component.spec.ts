import { SaveState, type SaveContext } from '../../../../state/memory/save/memory-save.types';
import { Directive, input, output } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryPanelComponent } from './memory-panel.component';
import { fixtureElement } from '../../../../test/support/fixture-element';
import { Overlay } from '../../elements/dialogs/overlay/overlay';

@Directive({ selector: 'dialog[ocOverlay]', exportAs: 'ocOverlay', standalone: true })
class OverlayStub {
  readonly ocOverlay = input(false);
  readonly returnFocusTo = input<HTMLElement>();
  readonly dismissDisabled = input(false);
  readonly overlayClosed = output<void>();
  readonly titleId = 'memory-detail-title';
}

function visibleText(fixture: ComponentFixture<MemoryPanelComponent>): string
{
  const element = fixtureElement(fixture);
  return element.textContent ?? '';
}

function requestUrl(input: RequestInfo | URL | undefined): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input instanceof Request) return input.url;
  return '';
}

afterEach(resetTestEnvironment);

function resetTestEnvironment(): void {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
}

function response<Body>(status: number, body: Body): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'cache-control': 'no-store' } });
}

const savedReceipt = {
  scopeId: 'scope', memoryId: 'fact-one', revision: 1, outcome: 'saved',
  savedAt: '2026-10-02T10:00:00Z',
};

function personalScope() {
  return { scopeId: 'scope', scopeKind: 'person', ownerId: 'member',
    audience: { kind: 'person', ownerId: 'member' }, canRead: true };
}

function fact(text: string) {
  return { memoryId: 'fact-one', revision: 1, text, kind: 'fact' as const, pinned: false,
    expiresAt: null, savedAt: '2026-10-02T10:00:00Z' };
}

function stubReplies(...replies: Response[]): void {
  let replyIndex = 0;
  function nextReply(): Promise<Response> {
    const reply = replies[replyIndex];
    replyIndex += 1;
    if (!reply) throw new Error('No reply was set for this memory read');
    return Promise.resolve(reply);
  }
  vi.stubGlobal('fetch', vi.fn(nextReply));
}

function createPanel(): ComponentFixture<MemoryPanelComponent> {
  TestBed.configureTestingModule({ imports: [MemoryPanelComponent] });
  TestBed.overrideComponent(MemoryPanelComponent, {
    remove: { imports: [Overlay] },
    add: { imports: [OverlayStub] },
  });
  return TestBed.createComponent(MemoryPanelComponent);
}

async function loadPanel(): Promise<ComponentFixture<MemoryPanelComponent>> {
  const fixture = createPanel();
  fixture.detectChanges();
  await vi.waitFor(checkMemoryLoaded.bind(null, fixture));
  return fixture;
}

function checkMemoryLoaded(fixture: ComponentFixture<MemoryPanelComponent>): void {
  fixture.detectChanges();
  if (visibleText(fixture).includes('Loading memory')) {
    throw new Error('Memory scopes are still loading');
  }
}

it('shows loading while scopes are pending', () => {
  vi.stubGlobal('fetch', vi.fn(waitForReply));
  TestBed.configureTestingModule({ imports: [MemoryPanelComponent] });
  const fixture = TestBed.createComponent(MemoryPanelComponent);
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Loading memory');
});

function waitForReply(): Promise<Response> {
  return new Promise<Response>(leaveReplyPending);
}

function leaveReplyPending(
  _resolve: (response: Response | PromiseLike<Response>) => void,
): void {
}

it.each([401, 403])('clears the panel after access is refused with %s', async (status) => {
  stubReplies(response(status, { status: 'refused' }));
  const fixture = await loadPanel();
  expect(visibleText(fixture)).toContain('Access changed');
});

it('shows unavailable when the scopes read fails', async () => {
  stubReplies(response(503, { status: 'unavailable' }));
  const fixture = await loadPanel();
  expect(visibleText(fixture)).toContain('Memory is unavailable');
});

it('shows an empty state when the permitted scope has no saved facts', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = await loadPanel();
  expect(visibleText(fixture)).toContain('No facts have been saved');
});

it('shows no results for a successful empty search', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const search = element.querySelector<HTMLInputElement>('input[type="search"]');
  if (!search) throw new Error('Missing search field');
  search.value = 'unknown topic';
  search.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('No matching facts');
});

it('keeps a readable fact visible when its source check is unavailable', async () => {
  const savedFact = fact('Keep the short project name.');
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1, nextCursor: null }),
    response(200, { scopeId: 'scope', fact: savedFact, canForget: false,
      sources: [{ status: 'unavailable' }] }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const factButton = element.querySelector<HTMLButtonElement>('.fact');
  if (!factButton) throw new Error('Missing fact button');
  factButton.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Keep the short project name.');
  expect(visibleText(fixture)).toContain('Source could not be checked');
});

it('clears the fact if its detail read is refused', async () => {
  const savedFact = fact('Private fact text.');
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1, nextCursor: null }),
    response(403, { status: 'refused' }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const factButton = element.querySelector<HTMLButtonElement>('.fact');
  if (!factButton) throw new Error('Missing fact button');
  factButton.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Access changed');
  expect(visibleText(fixture)).not.toContain('Private fact text.');
});

it('purges facts and ignores a pending reply when access is revoked', async () => {
  let finishList: ((response: Response) => void) | undefined;
  const savedFact = fact('Private pending fact.');
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    if (requestUrl(input).includes('/facts?')) {
      return new Promise<Response>((resolve) => { finishList = resolve; });
    }
    return Promise.resolve(response(200, { scopes: [personalScope()] }));
  }));
  const fixture = await loadPanel();
  const panel = fixture.componentInstance['panel'];
  const detail = {
    scopeId: 'scope',
    fact: savedFact,
    canForget: true,
    sources: [{ status: 'available' as const, label: 'Private source' }],
  };
  panel.detailLoaded({ kind: 'ok', detail });
  expect(panel.selectedFact()).toEqual(savedFact);
  expect(panel.sources()).toEqual(detail.sources);
  panel.revoke();
  finishList?.(response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1,
    nextCursor: null }));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).not.toContain('Private pending fact.');
  expect(visibleText(fixture)).not.toContain('Private source');
  expect(fixture.componentInstance['panel'].facts()).toEqual([]);
  expect(fixture.componentInstance['panel'].sources()).toEqual([]);
});

it('clears all rendered memory when the workspace reports denied access', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [fact('Workspace private fact.')],
      returnedCount: 1, nextCursor: null }));
  const fixture = await loadPanel();
  fixture.componentRef.setInput('accessDenied', true);
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Access changed');
  expect(visibleText(fixture)).not.toContain('Workspace private fact.');
  expect(fixture.componentInstance['panel'].scopes()).toEqual([]);
  expect(fixture.componentInstance['panel'].facts()).toEqual([]);
  expect(fixture.componentInstance['panel'].query()).toBe('');
  expect(fixture.componentInstance['panel'].cursor()).toBeNull();
  expect(fixture.componentInstance['panel'].nextCursor()).toBeNull();
});

it('shows rejected search input beside the search field', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    response(422, { status: 'invalid' }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const search = element.querySelector<HTMLInputElement>('input[type="search"]');
  if (!search) throw new Error('Missing search field');
  search.value = 'one two three four five six seven eight nine';
  search.dispatchEvent(new Event('input'));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Search input is invalid');
  expect(search.getAttribute('aria-describedby')).toBe('memory-search-error');
});

it('restarts from the first page after the saved facts change', async () => {
  const savedFact = fact('First page fact.');
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1,
      nextCursor: 'old-cursor' }),
    response(409, { status: 'refused' }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1,
      nextCursor: 'new-cursor' }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  element.querySelector<HTMLButtonElement>('.next')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
  const oldPageUrl = requestUrl(vi.mocked(fetch).mock.calls[2]?.[0]);
  const refreshedPageUrl = requestUrl(vi.mocked(fetch).mock.calls[3]?.[0]);
  expect(oldPageUrl).toContain('old-cursor');
  expect(refreshedPageUrl).not.toContain('old-cursor');
  expect(fixture.componentInstance['panel'].nextCursor()).toBe('new-cursor');
});

it('shows the detail audience and saved fact metadata', async () => {
  const savedFact = fact('A shared project fact.');
  savedFact.revision = 4;
  savedFact.pinned = true;
  stubReplies(response(200, { scopes: [{ ...personalScope(), scopeKind: 'group',
    audience: { kind: 'group', ownerId: 'group-a' } }] }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1, nextCursor: null }),
    response(200, { scopeId: 'scope', fact: savedFact, sources: [], canForget: false }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  element.querySelector<HTMLButtonElement>('.fact')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Shared with group group-a');
  expect(visibleText(fixture)).toContain('Revision');
  expect(visibleText(fixture)).toContain('4');
  expect(visibleText(fixture)).toContain('Pinned for initial context; loading is not enabled yet');
  expect(visibleText(fixture)).toContain('2 October 2026');
  const detailDialog = element.querySelector<HTMLDialogElement>('.detail');
  expect(detailDialog?.getAttribute('aria-labelledby')).toBe('memory-detail-title');
});

it('shows a missing fact separately from a service failure', async () => {
  const savedFact = fact('The fact has since been removed.');
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [savedFact], returnedCount: 1,
      nextCursor: null }),
    response(200, { status: 'unavailable', scopeId: 'scope', memoryId: 'fact-one',
      revision: 1, reason: 'missing' }));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  element.querySelector<HTMLButtonElement>('.fact')?.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('This fact or its text is no longer available.');
  expect(visibleText(fixture)).not.toContain('Details are unavailable right now.');
});

it('cancels the store form without making a request', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = await loadPanel();
  const requestCount = vi.mocked(fetch).mock.calls.length;
  fixture.componentInstance['openStore']();
  fixture.detectChanges();
  fixture.componentInstance['saveForm'].cancel();
  fixture.detectChanges();
  expect(vi.mocked(fetch).mock.calls).toHaveLength(requestCount);
});

it('uses UTF-8 bytes and keeps Preference unavailable outside person memory', async () => {
  stubReplies(response(200, { scopes: [{ ...personalScope(), scopeKind: 'group' }] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('é'.repeat(2049));
  expect(fixture.componentInstance['saveForm'].bytes()).toBe(4098);
  expect(fixture.componentInstance['saveForm'].validation()).toContain('4,096 UTF-8 bytes');
  fixture.componentInstance['saveForm'].changeText('A useful group fact');
  fixture.componentInstance['saveForm'].changeKind('preference');
  expect(fixture.componentInstance['saveForm'].validation()).toContain('only be saved');
});

it('shows a saved receipt only after the write is accepted', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    response(200, savedReceipt));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('Remember this detail');
  await fixture.componentInstance['saveForm'].save();
  fixture.detectChanges();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Saved);
  expect(visibleText(fixture)).toContain('Saved in Only you');
  const request = vi.mocked(fetch).mock.calls[2];
  expect(request?.[1]?.method).toBe('POST');
  expect(request?.[1]?.body).toEqual(expect.stringContaining('Remember this detail'));
});

it('sends only a source already returned as available by the detail read', async () => {
  const saved = fact('Read the source before reusing its reference.');
  const scopes = { scopes: [personalScope()] };
  const page = { scopeId: 'scope', facts: [saved], returnedCount: 1, nextCursor: null };
  const available = { conversationId: 'chat-one', messageId: 'message-one' };
  const refused = { conversationId: 'private-chat', messageId: 'private-message' };
  const sources = [
    { status: 'available', label: 'Checked conversation', reference: available },
    { status: 'refused', label: 'Unavailable conversation', reference: refused },
  ];
  const detail = { scopeId: 'scope', fact: saved, canForget: false, sources };
  stubReplies(response(200, scopes), response(200, page), response(200, detail), response(200, savedReceipt));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const row = element.querySelector<HTMLButtonElement>('.fact');
  if (!row)
    throw new Error('Missing source fact');
  row.click();
  await fixture.whenStable();
  fixture.detectChanges();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('A source linked by the server');
  await fixture.componentInstance['saveForm'].save();
  const body = vi.mocked(fetch).mock.calls[3]?.[1]?.body;
  expect(body).toEqual(expect.stringContaining('message-one'));
  expect(body).not.toEqual(expect.stringContaining('private-message'));
});

it('checks an unknown command with GET and never sends it again', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    new Response('', { status: 503 }),
    response(200, savedReceipt));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('Check the original request');
  await fixture.componentInstance['saveForm'].save();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Unconfirmed);
  await fixture.componentInstance['saveForm'].checkStatus();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Saved);
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls[2]?.[1]?.method).toBe('POST');
  expect(calls[3]?.[1]?.method).toBeUndefined();
  expect(requestUrl(calls[3]?.[0])).toContain('/changes/mem_');
});

it('keeps an unknown command available after Cancel is pressed', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    new Response('', { status: 503 }));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('Check the original request');
  await fixture.componentInstance['saveForm'].save();
  const originalCommandId = fixture.componentInstance['saveForm'].commandId();
  fixture.componentInstance['saveForm'].cancel();
  expect(fixture.componentInstance['saveForm'].visible()).toBe(true);
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Unconfirmed);
  expect(fixture.componentInstance['saveForm'].commandId()).toBe(originalCommandId);
  await fixture.componentInstance['saveForm'].checkStatus();
  expect(requestUrl(vi.mocked(fetch).mock.calls[3]?.[0])).toContain(originalCommandId);
});

it('shows the validation explanation beside invalid stored text', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('é'.repeat(2049));
  fixture.detectChanges();
  const field = fixtureElement(fixture).querySelector<HTMLTextAreaElement>('.fact-entry textarea');
  expect(visibleText(fixture)).toContain('Facts must be 1 to 4,096 UTF-8 bytes.');
  expect(field?.getAttribute('aria-invalid')).toBe('true');
});

it('clears every store field and pending command when the write is refused', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    response(403, { status: 'refused' }));
  const fixture = await loadPanel();
  openPrivateDraft(fixture, 'Private draft');
  await fixture.componentInstance['saveForm'].save();
  expect(fixture.componentInstance['saveForm'].visible()).toBe(false);
  expect(fixture.componentInstance['saveForm'].text()).toBe('');
  expect(fixture.componentInstance['saveForm'].commandId()).toBe('');
  expect(fixture.componentInstance['saveForm'].source()).toBeUndefined();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Editing);
});

it('clears the store draft and command when the requester changes', async () => {
  let finishWrite: ((result: Response) => void) | undefined;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    if (url.endsWith('/scopes')) {
      const scopes = vi.mocked(fetch).mock.calls.length === 1
        ? [personalScope()] : [];
      return Promise.resolve(response(200, { scopes }));
    }
    if (init?.method === 'POST') {
      return new Promise<Response>((resolve) => { finishWrite = resolve; });
    }
    return Promise.resolve(response(200, { scopeId: 'scope', facts: [], returnedCount: 0,
      nextCursor: null }));
  }));
  const fixture = await loadPanel();
  openPrivateDraft(fixture, 'Another person’s draft');
  const pendingWrite = fixture.componentInstance['saveForm'].save();
  expect(finishWrite).toBeDefined();
  fixture.componentRef.setInput('requesterId', 'first-member');
  fixture.detectChanges();
  fixture.componentRef.setInput('requesterId', 'another-member');
  fixture.detectChanges();
  await fixture.whenStable();
  finishWrite?.(response(200, savedReceipt));
  await pendingWrite;
  expect(fixture.componentInstance['saveForm'].visible()).toBe(false);
  expect(fixture.componentInstance['saveForm'].text()).toBe('');
  expect(fixture.componentInstance['saveForm'].commandId()).toBe('');
  expect(fixture.componentInstance['saveForm'].source()).toBeUndefined();
});

it('waits for Retry-After and retries only a definitely busy command', async () => {
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }),
    new Response(JSON.stringify({ status: 'unavailable', reason: 'memory_busy' }), {
      status: 503, headers: { 'retry-after': '1' },
    }),
    response(409, { outcome: 'failed' }));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('Try this after the busy slot clears');
  await fixture.componentInstance['saveForm'].save();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Busy);
  vi.useFakeTimers();
  const retry = fixture.componentInstance['saveForm'].retryBusy();
  await vi.advanceTimersByTimeAsync(1000);
  await retry;
  vi.useRealTimers();
  expect(fixture.componentInstance['saveForm'].state()).toBe(SaveState.Failed);
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls[2]?.[1]?.method).toBe('POST');
  expect(calls[3]?.[1]?.method).toBe('POST');
  expect(calls[2]?.[1]?.body).toBe(calls[3]?.[1]?.body);
});

function applyingResponse(): Response {
  const body = { status: 'unavailable', reason: 'permissions_applying' };
  return new Response(JSON.stringify(body), { status: 503, headers: { 'retry-after': '1' } });
}

it('shows setup while scopes permissions apply, then loads without another action',
  async function scopesApplying() {
    vi.useFakeTimers();
    stubReplies(applyingResponse(), response(200, { scopes: [personalScope()] }),
      response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
    const fixture = createPanel();
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('Setting up your memory...');
    expect(visibleText(fixture)).not.toContain('Memory is unavailable');
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('No facts have been saved');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

it.each([401, 403, 404])('shows refusal %s at once without retrying it',
  async function refusalWithoutRetry(status) {
    vi.useFakeTimers();
    stubReplies(response(status, { status: 'refused', reason: 'permissions_applying' }));
    const fixture = createPanel();
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('Access changed');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

it('shows a real outage at once without retrying it', async function outageWithoutRetry() {
  vi.useFakeTimers();
  stubReplies(response(503, { status: 'unavailable', reason: 'memory_unavailable' }));
  const fixture = createPanel();
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Memory is unavailable');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('stops waiting after thirty seconds with bounded backoff', async function setupDeadline() {
  vi.useFakeTimers();
  function stillApplying(): Promise<Response> {
    return Promise.resolve(applyingResponse());
  }
  vi.stubGlobal('fetch', vi.fn(stillApplying));
  const fixture = createPanel();
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(999);
  expect(fetch).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1999);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(26_999);
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Setting up your memory...');
  await vi.advanceTimersByTimeAsync(1);
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Memory is unavailable');
  const requestsAtDeadline = vi.mocked(fetch).mock.calls.length;
  expect(requestsAtDeadline).toBeLessThanOrEqual(9);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(requestsAtDeadline);
});

it('cancels setup retries when the panel is destroyed', async function cancelSetup() {
  vi.useFakeTimers();
  stubReplies(applyingResponse());
  const fixture = createPanel();
  fixture.detectChanges();
  await vi.advanceTimersByTimeAsync(0);
  fixture.destroy();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('waits for the first facts read when permissions are still applying',
  async function firstFactsApplying() {
    vi.useFakeTimers();
    stubReplies(response(200, { scopes: [personalScope()] }), applyingResponse(),
      response(200, { scopeId: 'scope', facts: [fact('A saved personal fact')],
        returnedCount: 1, nextCursor: null }));
    const fixture = createPanel();
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('Setting up your memory...');
    await vi.advanceTimersByTimeAsync(1000);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('A saved personal fact');
  });

it('waits for the first detail read when permissions are still applying',
  async function firstDetailApplying() {
    stubReplies(response(200, { scopes: [personalScope()] }),
      response(200, { scopeId: 'scope', facts: [fact('A saved personal fact')],
        returnedCount: 1, nextCursor: null }), applyingResponse(),
      response(200, { scopeId: 'scope', fact: fact('A saved personal fact'), sources: [],
        canForget: false, canCorrect: false }));
    const fixture = await loadPanel();
    vi.useFakeTimers();
    const button = fixtureElement(fixture).querySelector<HTMLButtonElement>('button.fact');
    if (!button) throw new Error('Missing saved fact');
    button.click();
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(visibleText(fixture)).toContain('Setting up your memory...');
    await vi.advanceTimersByTimeAsync(1000);
    fixture.detectChanges();
    expect(visibleText(fixture)).not.toContain('Setting up your memory...');
    expect(visibleText(fixture)).toContain('No source was recorded');
  });

/** A successful response must still belong to the selected scope. */
async function rejectsUnrelatedPage()
{
  const scopes = { scopes: [personalScope()] };
  const unrelated = fact('Private text from a different scope');
  const page = { scopeId: 'other', facts: [unrelated], returnedCount: 1, nextCursor: null };
  stubReplies(response(200, scopes), response(200, page));
  const fixture = await loadPanel();
  await fixture.whenStable();
  const text = visibleText(fixture);
  expect(text).not.toContain(unrelated.text);
  expect(text).toContain('Memory could not be loaded');
}

/** A detail from a different fact cannot replace the row that the person opened. */
async function rejectsUnrelatedDetail()
{
  const scopes = { scopes: [personalScope()] };
  const selected = fact('Selected fact');
  const page = { scopeId: 'scope', facts: [selected], returnedCount: 1, nextCursor: null };
  const unrelated = { ...selected, memoryId: 'another', text: 'Private unrelated text' };
  const detail = { scopeId: 'scope', fact: unrelated, canForget: true, sources: [] };
  stubReplies(response(200, scopes), response(200, page), response(200, detail));
  const fixture = await loadPanel();
  const element = fixtureElement(fixture);
  const row = element.querySelector<HTMLButtonElement>('.fact');
  if (!row)
    throw new Error('Missing fact');
  row.click();
  await fixture.whenStable();
  fixture.detectChanges();
  const text = visibleText(fixture);
  expect(text).not.toContain(unrelated.text);
  expect(text).toContain('Details are unavailable');
}

it('refuses a page for a different scope', rejectsUnrelatedPage);
it('refuses a detail for a different fact', rejectsUnrelatedDetail);

/** A saved receipt for another scope cannot confirm the command shown here. */
async function rejectsUnrelatedSave()
{
  const scopes = { scopes: [personalScope()] };
  const page = { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null };
  const unrelated = { ...savedReceipt, scopeId: 'other' };
  stubReplies(response(200, scopes), response(200, page), response(200, unrelated),
    response(200, savedReceipt));
  const fixture = await loadPanel();
  fixture.componentInstance['openStore']();
  fixture.componentInstance['saveForm'].changeText('Check this receipt');
  await fixture.componentInstance['saveForm'].save();
  fixture.detectChanges();
  expect(visibleText(fixture)).not.toContain('Saved in Only you');
  expect(visibleText(fixture)).toContain('Outcome unknown');
  await fixture.componentInstance['saveForm'].checkStatus();
  fixture.detectChanges();
  expect(visibleText(fixture)).toContain('Saved in Only you');
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls).toHaveLength(4);
  expect(calls[2]?.[1]?.method).toBe('POST');
  expect(calls[3]?.[1]?.method ?? 'GET').toBe('GET');
}

it('checks the original request after a save receipt for another scope', rejectsUnrelatedSave);

/** Verify that the draft holds a real source before checking that access loss clears it. */
function openPrivateDraft(fixture: ComponentFixture<MemoryPanelComponent>, text: string): void
{
  const reference = { conversationId: 'private-chat', messageId: 'private-message' };
  const context: SaveContext = {
    scopeId: 'scope',
    scopeKind: 'person',
    sources: [{ status: 'available', reference }],
  };
  const form = fixture.componentInstance['saveForm'];
  form.open(context);
  form.changeText(text);
  expect(form.source()).toEqual(reference);
}
it('keeps Memory closed when access is already denied on arrival', refusesInitialRead);

/** Even a change of requester must wait until the parent explicitly restores access. */
async function refusesInitialRead(): Promise<void>
{
  stubReplies(response(200, { scopes: [personalScope()] }),
    response(200, { scopeId: 'scope', facts: [], returnedCount: 0, nextCursor: null }));
  const fixture = createPanel();
  fixture.componentRef.setInput('accessDenied', true);
  fixture.componentRef.setInput('requesterId', 'first');
  fixture.detectChanges();
  fixture.componentRef.setInput('requesterId', 'next');
  fixture.detectChanges();
  expect(fetch).not.toHaveBeenCalled();
  expect(visibleText(fixture)).toContain('Access changed');

  fixture.componentRef.setInput('accessDenied', false);
  fixture.detectChanges();
  await vi.waitFor(checkMemoryLoaded.bind(null, fixture));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(visibleText(fixture)).toContain('Remember a fact');
}
