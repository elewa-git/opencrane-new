import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { modelAccessCommandSchema } from '@opencrane/protocol-models-access';
import { z } from 'zod';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { findButton } from '../../../../../../test/support/models/model-controls';
import { ModelAccessEditorComponent } from './model-access-editor.component';

function openDialog(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}
function closeDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
}
Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
  configurable: true, writable: true, value: openDialog,
});
Object.defineProperty(HTMLDialogElement.prototype, 'close', {
  configurable: true, writable: true, value: closeDialog,
});

const modelId = 'gpt-6.1-sol';
const base = `/api/org/models/${modelId}/access`;
const key = `model-access:${modelId}`;
const reference = { modelId, commandId: 'original-command', operation: 'revoke' };
const unavailable = { status: 'not_available_yet' };
const time = '2026-10-14T09:00:00Z';
const access = { modelId, expectedSequence: 5, loadedAt: time, canManage: true,
  grants: [], grantTotal: 0, explanations: { configuredUses: unavailable },
  availability: { registrySupported: true, selectedConnection: unavailable,
    enabledModel: unavailable, connection: unavailable, key: unavailable, verification: unavailable },
  projection: { content: 'current', sequence: 5 } };
const status = { status: 'appended', modelId, commandId: reference.commandId,
  operation: 'grant.revoked', sequence: 5, changeId: 'change-one', currentSequence: 5,
  projection: { content: 'current', iam: 'current' } };
type Handler = (url: string, options?: RequestInit) => Response | Promise<Response>;
let fixture: ComponentFixture<ModelAccessEditorComponent>;

function page(ids: string[], next: string | null): Response {
  function row(id: string) {
    return { id, displayName: `Candidate ${id}` };
  }
  const rows = ids.map(row);
  return Response.json({ rows, next, loadedAt: time, projection: access.projection });
}
async function mount(handler: Handler): Promise<ModelAccessEditorComponent> {
  function fetchReply(input: RequestInfo | URL, options?: RequestInit) {
    let url: string;
    if (typeof input === 'string') url = input;
    else if (input instanceof URL) url = input.href;
    else url = input.url;
    return Promise.resolve(handler(url, options));
  }
  vi.stubGlobal('fetch', fetchReply);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ imports: [ModelAccessEditorComponent] });
  fixture = TestBed.createComponent(ModelAccessEditorComponent);
  fixture.detectChanges();
  await fixture.componentInstance.open(modelId, document.createElement('button'));
  fixture.detectChanges();
  return fixture.componentInstance;
}
function button(name: string): HTMLButtonElement | undefined
{
  return findButton(fixtureElement(fixture), name);
}
async function more(): Promise<void> {
  fixture.detectChanges();
  const target = button('Load more');
  expect(target).toBeDefined();
  target?.click();
  function finished() {
    expect(fixture.componentInstance['store'].picking()).toBe(false);
  }
  await vi.waitFor(finished);
  fixture.detectChanges();
}
function store(): void {
  sessionStorage.setItem(key, JSON.stringify(reference));
}
function rows(editor: ModelAccessEditorComponent): string[] {
  function id(row: { id: string }) {
    return row.id;
  }
  return editor['store'].candidates()?.rows.map(id) ?? [];
}
function cleanUp(): void {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
}
afterEach(cleanUp);

async function pagesCandidates(): Promise<void> {
  const requests: string[] = [];
  const pending = deferredReply();
  let failed = true;
  function serve(url: string) {
    if (url === base) return Response.json(access);
    requests.push(url);
    if (!url.includes('after=')) return page(['one'], 'cursor');
    if (failed) return Response.json({}, { status: 503 });
    return pending.promise;
  }
  const editor = await mount(serve);
  await editor['store'].add('team');
  await more();
  expect(rows(editor)).toEqual(['one']);
  failed = false;
  const loading = more();
  fixture.detectChanges();
  expect(button('Load more')?.disabled).toBe(true);
  button('Load more')?.click();
  pending.release(page(['one', 'two', 'two'], null));
  await loading;
  expect(requests).toEqual([`${base}/candidates?kind=team&limit=50`,
    `${base}/candidates?kind=team&after=cursor&limit=50`,
    `${base}/candidates?kind=team&after=cursor&limit=50`]);
  expect(rows(editor)).toEqual(['one', 'two']);
  expect(button('Load more')).toBeUndefined();
}
it('pages with the same kind and cursor, deduplicates, retries and prevents double reads',
  pagesCandidates);

async function discardsOldCandidates(): Promise<void> {
  const pending = deferredReply();
  const requests: string[] = [];
  function serve(url: string) {
    if (url === base) return Response.json(access);
    requests.push(url);
    if (url.includes('after=')) return pending.promise;
    return page(['first'], 'cursor');
  }
  const editor = await mount(serve);
  await editor['store'].add('member');
  const loading = more();
  await editor['store'].add('team');
  pending.release(page(['late'], null));
  await loading;
  expect(rows(editor)).toEqual(['first']);
  expect(requests.at(-1)).toBe(`${base}/candidates?kind=team&limit=50`);
  editor.close();
  await editor.open(modelId, document.createElement('button'));
  await editor['store'].add('team');
  const closing = more();
  editor.close();
  await closing;
  expect(rows(editor)).toEqual([]);
}
it('resets paging on a kind switch and ignores successful replies after switch or close',
  discardsOldCandidates);

async function recoversStoredCommand(operation: 'grant' | 'revoke'): Promise<void> {
  const pending = deferredReply();
  const posts: string[] = [];
  const reads: string[] = [];
  const storedFields = z.record(z.string(), z.string());
  let stored: Record<string, string> | undefined;
  let commandId = '';
  function serve(url: string, options?: RequestInit) {
    if (options?.method === 'POST') {
      stored = storedFields.parse(JSON.parse(sessionStorage.getItem(key) ?? 'null'));
      commandId = stored['commandId'] ?? '';
      posts.push(typeof options.body === 'string' ? options.body : '');
      return pending.promise;
    }
    if (url.includes('/changes/')) {
      reads.push(url);
      const receiptOperation = operation === 'grant' ? 'grant.given' : 'grant.revoked';
      return Response.json({ ...status, commandId, operation: receiptOperation });
    }
    return Response.json(access);
  }
  const editor = await mount(serve);
  editor['store'].choose(operation, 'team', 'private-grantee');
  const saving = editor['store'].save();
  await editor['store'].save();
  expect(commandId).toMatch(/^[\w-]+$/u);
  expect(stored).toEqual({ modelId, commandId, operation });
  fixture.destroy();
  const restored = await mount(serve);
  expect(restored['store'].phase()).toBe('saved');
  expect(sessionStorage.getItem(key)).toBeNull();
  expect(posts).toHaveLength(1);
  expect(reads).toEqual([`${base}/changes/${commandId}`]);
  pending.release(Response.json({}, { status: 503 }));
  await saving;
}
it.each(['grant', 'revoke'] as const)('stores only the %s reference before POST and recovers without POST',
  recoversStoredCommand);

async function keepsRecoveryReadOnly(outcome: string | number): Promise<void> {
  store();
  const requests: string[] = [];
  const methods: string[] = [];
  let lists = 0;
  function serve(url: string, options?: RequestInit): Response {
    methods.push(options?.method ?? 'GET');
    if (!url.includes('/changes/')) {
      lists += 1;
      if (outcome === 'list' && lists > 1) return Response.json({}, { status: 503 });
      return Response.json(access);
    }
    requests.push(url);
    if (outcome === 0) throw new Error('Offline');
    if (typeof outcome === 'number') return Response.json({ status: 'unavailable' }, { status: outcome });
    if (outcome === 'applying') {
      return Response.json({ ...status, projection: { content: 'current', iam: 'applying' } });
    }
    if (outcome === 'content') {
      return Response.json({ ...status, projection: { content: 'applying', iam: 'current' } });
    }
    if (outcome === 'list') return Response.json(status);
    const other = outcome === 'operation' ? 'grant.given' : 'another';
    return Response.json({ ...status, [outcome]: other });
  }
  const editor = await mount(serve);
  const applying = outcome === 'applying' || outcome === 'content';
  expect(editor['store'].phase()).toBe(applying ? 'applying' : 'unknown');
  expect(requests).toHaveLength(applying ? 3 : 1);
  expect(new Set(requests)).toEqual(new Set([`${base}/changes/${reference.commandId}`]));
  expect(button('Check status')).toBeDefined();
  expect(button('Try again')).toBeUndefined();
  expect(button('Save access')).toBeUndefined();
  await editor['store'].send();
  await editor['store'].check();
  expect(methods).not.toContain('POST');
  expect(sessionStorage.getItem(key)).not.toBeNull();
}
it.each([404, 503, 0, 'applying', 'commandId', 'modelId', 'operation', 'content', 'list'])(
  'keeps reload recovery read-only for %s', keepsRecoveryReadOnly);

async function keepsFailedAccessUnknown(code: number): Promise<void> {
  store();
  const requests: string[] = [];
  function serve(url: string) {
    requests.push(url);
    if (code === 0) throw new Error('Offline');
    return Response.json({ status: 'unavailable' }, { status: code });
  }
  const editor = await mount(serve);
  expect(editor['store'].phase()).toBe('unknown');
  expect(requests).toEqual([base]);
  expect(button('Check status')).toBeDefined();
  expect(button('Save access')).toBeUndefined();
  expect(button('Try again')).toBeUndefined();
}
it.each([404, 503, 0])('keeps a failed access read after reload unknown: %s', keepsFailedAccessUnknown);

async function clearsDeniedRecovery(code: number): Promise<void> {
  for (const read of ['', '/candidates', '/changes/', 'parent']) {
    function serve(url: string) {
      if (read !== 'parent' && url.includes(`${base}${read}`)) return Response.json({}, { status: code });
      return Response.json(access);
    }
    store();
    sessionStorage.setItem('model-access:another', JSON.stringify({ ...reference, modelId: 'another' }));
    if (read === '/candidates') sessionStorage.removeItem(key);
    const editor = await mount(serve);
    if (read === '/candidates') await editor['store'].add('member');
    if (read === 'parent') {
      fixture.componentRef.setInput('denied', true);
      fixture.detectChanges();
    }
    expect(sessionStorage.length).toBe(0);
    expect(editor['store'].phase()).toBe('access');
    fixture.destroy();
  }
}
it.each([401, 403])('clears every stored reference on %s from any read or parent denial',
  clearsDeniedRecovery);

async function discardsInvalidRecovery(value: string): Promise<void> {
  sessionStorage.setItem(key, value);
  function serve() {
    return Response.json(access);
  }
  const editor = await mount(serve);
  expect(editor['store'].phase()).toBe('ready');
  expect(sessionStorage.getItem(key)).toBeNull();
}
it.each(['', 'broken', JSON.stringify({ ...reference, body: {} }),
  JSON.stringify({ ...reference, modelId: 'another' })])('drops an invalid stored entry: %s', discardsInvalidRecovery);

async function removesProvedOutcome(code: number): Promise<void> {
  const stored: (string | null)[] = [];
  function serve(_url: string, options?: RequestInit) {
    if (options?.method !== 'POST') return Response.json(access);
    stored.push(sessionStorage.getItem(key));
    const outcome = code === 200 ? 'no_effect' : 'unavailable';
    return Response.json({ status: outcome }, { status: code });
  }
  const editor = await mount(serve);
  editor['store'].choose('revoke', 'team', 'one');
  await editor['store'].save();
  expect(sessionStorage.getItem(key)).toBeNull();
  if (code === 503) await editor['store'].send();
  expect(stored).toHaveLength(code === 503 ? 2 : 1);
  expect(stored).not.toContain(null);
}
it.each([409, 200, 503])('removes a reference on a proved POST outcome %s', removesProvedOutcome);

async function handlesBlockedStorage(): Promise<void> {
  function blocked(): never {
    throw new Error('Storage blocked');
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
  function serve(_url: string, options?: RequestInit) {
    if (options?.method === 'POST') return Response.json({ status: 'no_effect' });
    return Response.json(access);
  }
  const editor = await mount(serve);
  editor['store'].choose('revoke', 'team', 'one');
  await editor['store'].save();
  expect(editor['store'].phase()).toBe('no_effect');
}
it('continues safely when storage throws', handlesBlockedStorage);

/** A receipt with the wrong model cannot authorise a second submission. */
async function checksOriginalReference()
{
  const writes: string[] = [];
  const reads: string[] = [];
  function serve(url: string, options?: RequestInit)
  {
    if (options?.method === 'POST')
    {
      writes.push(url);
      if (typeof options.body !== 'string')
        throw new Error('Expected the original access command');
      const command = modelAccessCommandSchema.parse(JSON.parse(options.body));
      const receipt = {
        status: 'appended', modelId: 'another', commandId: command.commandId,
        operation: 'grant.revoked', sequence: 6, changeId: 'change-two',
      };
      return Response.json(receipt);
    }
    if (url.includes('/changes/'))
    {
      reads.push(url);
      return Response.json({ status: 'missing' }, { status: 404 });
    }
    return Response.json(access);
  }
  const editor = await mount(serve);
  editor['store'].choose('revoke', 'team', 'one');
  await editor['store'].save();
  expect(editor['store'].phase()).toBe('unknown');
  const commandId = editor['store'].reference();
  expect(commandId).toMatch(/^[\w-]+$/u);
  expect(reads).toHaveLength(0);
  await editor['store'].save();
  await editor['store'].check();
  expect(writes).toEqual([base]);
  expect(reads).toEqual([base + '/changes/' + commandId]);
  expect(editor['store'].phase()).toBe('unknown');
}

it('checks the original reference after a mismatched receipt without saving twice',
  checksOriginalReference);

/** A server code must never select a property inherited from an ordinary object. */
async function conflictReason(reason: string, message: string)
{
  function serve(_url: string, request?: RequestInit)
  {
    if (request?.method === 'POST')
      return Response.json({ status: 'conflict', reason }, { status: 409 });
    return Response.json(access);
  }
  const editor = await mount(serve);
  const store = editor['store'];
  store.choose('revoke', 'team', 'one');
  await store.save();
  fixture.detectChanges();
  expect(store.phase()).toBe('conflict');
  expect(store.detail()).toBe(message);
  expect(fixtureElement(fixture).textContent).toContain(message);
  expect(sessionStorage.getItem(key)).toBeNull();
}

const fallback = 'The grant list may have changed.';
it.each([
  ['__proto__', fallback],
  ['constructor', fallback],
  ['toString', fallback],
  ['unrecognised', fallback],
  ['target_changed', 'This person or assistant changed during the access check.'],
])('uses only a known access refusal message for %s', conflictReason);

/** Keep the drawer’s empty message and show only the tasks that use this model. */
async function showsModelTasks()
{
  function grantList()
  {
    return Response.json(access);
  }

  const editor = await mount(grantList);
  const store = editor['store'];
  expect(store.taskRoute()).toBe('No default task route');
  const routing = {
    chat_turn: { model: modelId, reason: 'Chat' },
    demanding_task: { model: 'another-model', reason: 'Hard' },
    document_review: { model: modelId, reason: 'Documents' },
  };
  fixture.componentRef.setInput('routing', routing);
  fixture.detectChanges();
  expect(store.taskRoute()).toBe('chat turn, document review');
}

it('shows a model’s tasks in the saved order', showsModelTasks);
