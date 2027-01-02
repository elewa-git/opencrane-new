import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { z } from 'zod';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { dialogFixture } from '../../../../../test/support/dialog-fixture';
import { SharedAssistantAdminComponent } from './shared-assistant-admin.component';

const group: GroupRow = {
  groupId: 'sales', name: 'Sales team', membershipSource: 'local', position: 1,
  payingGroupId: 'sales', members: [],
  access: { source: 'group_membership', conversationAccess: false,
    personalMemoryAccess: false,
    grants: [{ resourceType: 'model', resourceId: 'gpt-6-luna', relation: 'use' }] },
};
const otherGroup = {
  ...group, groupId: 'support', name: 'Support team', payingGroupId: 'support',
};

let fetchMock: MockInstance<typeof fetch>;
let firstLostCreateBody: z.infer<typeof createBodySchema> | undefined;
let statusReadCount = 0;

const dialog = dialogFixture();
beforeEach(dialog.install);
afterEach(dialog.restore);

const createBodySchema = z.object({
  commandId: z.string(),
  assistantId: z.string(),
  groupId: z.string(),
  payingGroupId: z.string(),
  name: z.string(),
  grants: z.array(z.object({
    resourceType: z.enum(['model', 'mcp_server']),
    resourceId: z.string(),
  })),
}).strict();

function readCreateBody(init: RequestInit | undefined): z.infer<typeof createBodySchema> {
  if (typeof init?.body !== 'string') throw new Error('Expected a JSON create body');
  return createBodySchema.parse(JSON.parse(init.body));
}

function rows() {
  return Response.json({ rows: [] });
}

function models() {
  return Response.json({ models: [{ id: 'gpt-6-luna', retired: false }] });
}

function currentChange(assistantId: string, commandId: string) {
  return Response.json({ status: 'appended', assistantId, sequence: 1, changeId: commandId,
    projection: { content: 'current', iam: 'current' } });
}

async function mount(): Promise<HTMLElement> {
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(fetchAdminRequest);
  const fixture = TestBed.createComponent(SharedAssistantAdminComponent);
  fixture.componentRef.setInput('groupId', 'sales');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => {
    const input = root.querySelector('#assistant-name');
    if (input) return;
    throw new Error(`Assistant choices did not load: ${root.textContent}`);
  });
  return root;
}

function fetchAdminRequest(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = urlOf(input);
  if (url === '/api/groups/sales') return Promise.resolve(Response.json({ rows: [group] }));
  if (url === '/api/groups') return Promise.resolve(Response.json({ rows: [group, otherGroup] }));
  if (url === '/api/assistants' && init?.method !== 'POST') return Promise.resolve(rows());
  if (url === '/api/org/models') return Promise.resolve(models());
  if (url.includes('/changes/')) {
    const parts = url.split('/');
    const commandId = parts.at(-1) ?? '';
    const assistantId = parts.at(-3) ?? '';
    return Promise.resolve(currentChange(assistantId, commandId));
  }
  if (url === '/api/assistants' && init?.method === 'POST') {
    const body = readCreateBody(init);
    return Promise.resolve(Response.json({ status: 'appended', assistantId: body.assistantId,
      sequence: 1, changeId: body.commandId }));
  }
  throw new Error(`Unexpected request: ${url}`);
}

function rootText(root: HTMLElement): string { return root.textContent ?? ''; }

function nameField(root: HTMLElement): HTMLInputElement {
  const input = root.querySelector<HTMLInputElement>('#assistant-name');
  if (!input) throw new Error('Expected the assistant name field');
  return input;
}

function buttonNamed(root: HTMLElement, label: string): HTMLButtonElement {
  const buttons = [...root.querySelectorAll('button')];
  const button = buttons.find(buttonHasLabel.bind(null, label));
  if (!button) throw new Error(`Expected button named ${label}`);
  return button;
}

function buttonHasLabel(label: string, button: HTMLButtonElement): boolean {
  return button.textContent?.trim() === label;
}

function selectFirstGrant(root: HTMLElement): void {
  const checkbox = root.querySelector<HTMLInputElement>('.grant-choice input');
  if (!checkbox) throw new Error('Expected a grant choice');
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  vi.restoreAllMocks();
  groupReadCount = 0;
  firstLostCreateBody = undefined;
  statusReadCount = 0;
});

it('keeps a healthy list clean when refreshed', async () => {
  const root = await mount();
  const name = nameField(root);
  name.value = 'Typed before refresh';
  name.dispatchEvent(new Event('input', { bubbles: true }));
  selectFirstGrant(root);
  const payer = root.querySelector<HTMLSelectElement>('#assistant-payer');
  if (!payer) throw new Error('Expected the paying group field');
  payer.value = 'support';
  payer.dispatchEvent(new Event('change', { bubbles: true }));
  buttonNamed(root, 'Refresh').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('Create a shared assistant'));
  expect(rootText(root)).not.toContain('Could not load');
  expect(rootText(root)).not.toContain('Nothing changed by this read');
  expect(nameField(root).value).toBe('Typed before refresh');
  expect(root.querySelector<HTMLInputElement>('.grant-choice input')?.checked).toBe(true);
  expect(root.querySelector<HTMLSelectElement>('#assistant-payer')?.value).toBe('support');
});

it('keeps typed values after a refused create', async () => {
  const root = await mount();
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url === '/api/assistants' && init?.method === 'POST') {
      return Promise.resolve(Response.json({ status: 'refused' }, { status: 400 }));
    }
    return fetchAdminRequest(input, init);
  });
  const input = nameField(root);
  selectFirstGrant(root);
  input.value = 'A deliberately long team helper name';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  buttonNamed(root, 'Review assistant').click();
  await Promise.resolve();
  buttonNamed(root, 'Create assistant').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('server refused these details'));
  expect(nameField(root).value).toBe('A deliberately long team helper name');
});

it('keeps the form and typed values when a create is refused with 403', async () => {
  const root = await mount();
  const input = nameField(root);
  const typedName = 'Quarterly helper';
  input.value = typedName;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  selectFirstGrant(root);
  fetchMock.mockImplementation(fetchWithCreateRefused);
  buttonNamed(root, 'Review assistant').click();
  await Promise.resolve();
  buttonNamed(root, 'Create assistant').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('The server refused this assistant'));
  expect(nameField(root).value).toBe(typedName);
  expect(root.querySelector('.grant-choice input')).not.toBeNull();
  expect(rootText(root)).not.toContain('Your access changed');
});

it('clears a failed load message after a successful retry', async () => {
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(failFirstGroupRead);
  const fixture = TestBed.createComponent(SharedAssistantAdminComponent);
  fixture.componentRef.setInput('groupId', 'sales');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => expect(rootText(root)).toContain('Could not load the group assistant choices.'));
  buttonNamed(root, 'Try again').click();
  await vi.waitFor(() => expect(root.querySelector('#assistant-name')).not.toBeNull());
  expect(rootText(root)).not.toContain('Could not load the group assistant choices.');
  fixture.destroy();
});

it('keeps typed values and the command reference when the create reply is lost', async () => {
  const root = await mount();
  const input = nameField(root);
  selectFirstGrant(root);
  input.value = 'Typed assistant name';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url === '/api/assistants' && init?.method === 'POST') {
      return Promise.reject(new Error('reply lost'));
    }
    return fetchAdminRequest(input, init);
  });
  buttonNamed(root, 'Review assistant').click();
  await Promise.resolve();
  buttonNamed(root, 'Create assistant').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('We could not tell whether this was recorded'));
  expect(nameField(root).value).toBe('Typed assistant name');
  expect(rootText(root)).toContain('Check status');
  expect(rootText(root)).toContain('Reference:');
});

it('resends an unknown create with the same ids after status returns 404', async () => {
  const root = await mount();
  fetchMock.mockImplementation(fetchLostCreateThenMissing);
  nameField(root).value = 'Retry helper';
  nameField(root).dispatchEvent(new Event('input', { bubbles: true }));
  selectFirstGrant(root);
  buttonNamed(root, 'Review assistant').click();
  await Promise.resolve();
  buttonNamed(root, 'Create assistant').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('We could not tell whether'));
  buttonNamed(root, 'Check status').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('No record was found yet'));
  expect(rootText(root)).toContain('Send the same request again');
  buttonNamed(root, 'Send the same request again').click();
  await vi.waitFor(() => expect(rootText(root)).toContain('The assistant is recorded and'));
  const postBodies = fetchMock.mock.calls
    .filter(isCreateCall)
    .map(readCreateBodyFromCall);
  expect(postBodies).toHaveLength(2);
  expect(postBodies[1]).toEqual(firstLostCreateBody);
});

it('blocks another create while the first reply is still pending', async () => {
  let finishPost!: (reply: Response) => void;
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
    (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url === '/api/assistants' && init?.method === 'POST') {
      return new Promise<Response>(resolve => { finishPost = resolve; });
    }
    return fetchAdminRequest(input, init);
    });
  const fixture = TestBed.createComponent(SharedAssistantAdminComponent);
  fixture.componentRef.setInput('groupId', 'sales');
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  await vi.waitFor(() => {
    if (root.querySelector('#assistant-name')) return;
    throw new Error(`Assistant choices did not load: ${root.textContent}`);
  });
  nameField(root).value = 'Pending helper';
  selectFirstGrant(root);
  nameField(root).dispatchEvent(new Event('input', { bubbles: true }));
  buttonNamed(root, 'Review assistant').click();
  await Promise.resolve();
  buttonNamed(root, 'Create assistant').click();
  await vi.waitFor(() => expect(buttonNamed(root, 'Creating…').disabled).toBe(true));
  expect(buttonNamed(root, 'Refresh').disabled).toBe(true);
  const createButton = buttonNamed(root, 'Creating…');
  createButton.disabled = false;
  createButton.click();
  expect(fetchMock.mock.calls.filter(isCreateCall)).toHaveLength(1);
  buttonNamed(root, 'Cancel').click();
  expect(rootText(root)).toContain('Sending… this cannot be cancelled once sent');
  expect(rootText(root)).toContain('Review shared assistant');
  finishPost(Response.json({ status: 'appended', assistantId: 'team-one', sequence: 1,
    changeId: 'command-one' }));
  await fixture.whenStable();
  fixture.destroy();
});

it('clears a confirmed create so the next create gets a new command id', async () => {
  const root = await mount();
  const commandIds: string[] = [];
  fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    if (url === '/api/assistants' && init?.method === 'POST') {
      const body = readCreateBody(init);
      commandIds.push(body.commandId);
      return Promise.resolve(Response.json({ status: 'appended', assistantId: body.assistantId,
        sequence: 1, changeId: body.commandId }));
    }
    return fetchAdminRequest(input, init);
  });
  for (let createNumber = 0; createNumber < 2; createNumber += 1) {
    const typedName = `Repeated helper ${createNumber + 1}`;
    const currentNameField = nameField(root);
    currentNameField.value = typedName;
    currentNameField.dispatchEvent(new Event('input', { bubbles: true }));
    selectFirstGrant(root);
    buttonNamed(root, 'Review assistant').click();
    await Promise.resolve();
    buttonNamed(root, 'Create assistant').click();
    await vi.waitFor(() => expect(commandIds).toHaveLength(createNumber + 1));
    await vi.waitFor(() => expect(rootText(root)).toContain('Updated.'));
    await vi.waitFor(() => expect(nameField(root).value).toBe(''));
  }
  expect(commandIds).toHaveLength(2);
  expect(commandIds[0]).not.toBe(commandIds[1]);
});

function fetchWithCreateRefused(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const requestUrl = urlOf(input);
  if (requestUrl === '/api/assistants' && init?.method === 'POST') {
    return Promise.resolve(Response.json({ error: 'Model unavailable' }, { status: 403 }));
  }
  return fetchAdminRequest(input, init);
}

function fetchLostCreateThenMissing(
  input: RequestInfo | URL, init?: RequestInit,
): Promise<Response> {
  const requestUrl = urlOf(input);
  if (requestUrl === '/api/assistants' && init?.method === 'POST') {
    const requestBody = readCreateBody(init);
    if (!firstLostCreateBody) {
      firstLostCreateBody = requestBody;
      return Promise.reject(new Error('reply lost'));
    }
    return Promise.resolve(Response.json({ status: 'appended', assistantId: requestBody.assistantId,
      sequence: 1, changeId: requestBody.commandId }));
  }
  if (requestUrl.includes('/changes/')) {
    statusReadCount += 1;
    if (statusReadCount === 1) return Promise.resolve(Response.json({}, { status: 404 }));
    const path = requestUrl.split('/');
    const commandId = path.at(-1) ?? '';
    const assistantId = path.at(-3) ?? '';
    return Promise.resolve(currentChange(assistantId, commandId));
  }
  return fetchAdminRequest(input, init);
}

type FetchCall = MockInstance<typeof fetch>['mock']['calls'][number];

function isCreateCall(call: FetchCall): boolean {
  return urlOf(call[0]) === '/api/assistants' && call[1]?.method === 'POST';
}

function readCreateBodyFromCall(
  call: FetchCall,
): z.infer<typeof createBodySchema> {
  return readCreateBody(call[1]);
}

let groupReadCount = 0;

function failFirstGroupRead(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const requestUrl = urlOf(input);
  if (requestUrl === '/api/groups/sales') {
    groupReadCount += 1;
    if (groupReadCount === 1) return Promise.resolve(Response.json({}, { status: 503 }));
  }
  return fetchAdminRequest(input, init);
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function keepCheckedChoices(path: string, body: string)
{
  const root = await mount();
  const name = nameField(root);
  name.value = 'Remember my draft';
  name.dispatchEvent(new Event('input', { bubbles: true }));
  fetchMock.mockImplementation(incompleteList);
  buttonNamed(root, 'Refresh').click();
  await vi.waitFor(checkFailedRead);
  expect(nameField(root).value).toBe('Remember my draft');
  expect(rootText(root)).toContain('Sales team');

  function incompleteList(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    if (urlOf(input) === path)
      return Promise.resolve(new Response(body));
    return fetchAdminRequest(input, init);
  }

  function checkFailedRead()
  {
    expect(rootText(root)).toContain('Could not load the group assistant choices.');
  }
}

it.each([
  ['/api/assistants', '{"rows":[{"assistantId":"only-id"}]}'],
  ['/api/org/models', '{"models":[{"id":"gpt-6-luna","retired":"no"}]}'],
  ['/api/org/models', '{"models":[],"httpStatus":"403"}'],
])('keeps the draft and checked choices when %s is malformed', keepCheckedChoices);

async function loseAccessDuringRefresh(status: number, body: string)
{
  const root = await mount();
  fetchMock.mockImplementation(deniedModels);
  buttonNamed(root, 'Refresh').click();
  await vi.waitFor(checkLostAccess);
  expect(root.querySelector('#assistant-name')).toBeNull();
  expect(rootText(root)).not.toContain('Sales team');
  expect(rootText(root)).not.toContain('Support team');

  function deniedModels(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  {
    if (urlOf(input) === '/api/assistants')
      return Promise.resolve(Response.json({ rows: [{}] }));
    if (urlOf(input) === '/api/org/models')
      return Promise.resolve(new Response(body, { status }));
    return fetchAdminRequest(input, init);
  }

  function checkLostAccess()
  {
    expect(rootText(root)).toContain('Your access changed');
  }
}

it.each<[number, string]>([
  [401, 'no JSON'],
  [403, 'no JSON'],
  [200, '{"models":[],"httpStatus":403}'],
])('clears access despite malformed assistant rows when models return %i', loseAccessDuringRefresh);
