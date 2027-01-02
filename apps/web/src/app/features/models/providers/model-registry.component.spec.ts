import { expectSinglePaidCheck } from '../../../../../test/support/models/provider-paid-check';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import {
  providerCommand, type ProviderSample, type SeenProviderCommand,
} from '../../../../../test/support/models/provider-command.types';
import { ModelRegistryComponent } from './model-registry.component';
import { fixtureElement as screenElement } from '../../../../../test/support/fixture-element';
import { requiredButton } from '../../../../../test/support/models/model-controls';
import type { ProviderRow } from '../../../../../state/models/providers/requests/provider.types';

Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
  configurable: true,
  writable: true,
  value: openTestDialog,
});
Object.defineProperty(HTMLDialogElement.prototype, 'close', {
  configurable: true,
  writable: true,
  value: closeTestDialog,
});

const taskRouting = { chat_turn: { model: 'gpt-6.1-sol', reason: 'Chat' } };
const emptyProviderRead = { rows: [], loadedAt: '2026-10-07T09:00:00.000Z',
  access: { grantsAvailable: false, reason: 'p4_22_required' } };
const registryRead = { models: [{ id: 'gpt-6.1-sol', retired: false }], priceTableId: 'price-one', taskRouting };

function provider(providerId: string, name: string): ProviderRow {
  return { providerId, provider: 'openai', name, revision: 2, position: 2,
    saved: { changeId: `saved-${providerId}`, time: '2026-10-07T08:00:00.000Z', revision: 2,
      outcome: 'recorded' }, enabledModels: [], status: 'saved_unverified' };
}

function reply(body: ProviderSample, status = 200): Response
{
  return new Response(JSON.stringify(body), { status,
    headers: { 'content-type': 'application/json' } });
}

type RequestSeen = { url: string; method: string; body: string };
type RequestHandler = (request: RequestSeen) => Response | Promise<Response>;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function readRecord(value: string): SeenProviderCommand
{
  return providerCommand.parse(JSON.parse(value));
}

async function mount(handler: RequestHandler): Promise<ComponentFixture<ModelRegistryComponent>> {
  vi.stubGlobal('fetch', (input: RequestInfo | URL, options?: RequestInit) => {
    const url = requestUrl(input);
    const request = { url, method: options?.method ?? 'GET',
      body: typeof options?.body === 'string' ? options.body : '' };
    return Promise.resolve(handler(request));
  });
  TestBed.configureTestingModule({ imports: [ModelRegistryComponent] });
  const fixture = TestBed.createComponent(ModelRegistryComponent);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    const connect = screenElement(fixture).querySelector('.page-actions .button.primary');
    if (!(connect instanceof HTMLButtonElement)) throw new Error('Expected the connect button');
    expect(connect.disabled).toBe(false);
  });
  return fixture;
}

function clickButton(fixture: ComponentFixture<ModelRegistryComponent>, name: string): void {
  const button = requiredButton(screenElement(fixture), name);
  expect(button.disabled).toBe(false);
  button.click();
  fixture.detectChanges();
}

function clickDialogButton(fixture: ComponentFixture<ModelRegistryComponent>, name: string): void {
  const dialog = screenElement(fixture).querySelector('dialog[open]');
  if (!(dialog instanceof HTMLDialogElement)) throw new Error('Expected an open dialog');
  const button = [...dialog.querySelectorAll('button')]
    .find(matchesDialogButton(name));
  if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing dialog button: ${name}`);
  button.click();
  fixture.detectChanges();
}

function matchesDialogButton(name: string): (candidate: HTMLButtonElement) => boolean {
  return candidate => !candidate.classList.contains('implicit-submit')
    && !candidate.classList.contains('back')
    && candidate.textContent?.includes(name) === true;
}

function field(fixture: ComponentFixture<ModelRegistryComponent>, id: string): HTMLInputElement {
  const input = screenElement(fixture).querySelector(`#${id}`);
  if (!(input instanceof HTMLInputElement)) throw new Error(`Missing input: ${id}`);
  return input;
}

async function settle(fixture: ComponentFixture<ModelRegistryComponent>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
}

async function waitForText(fixture: ComponentFixture<ModelRegistryComponent>, text: string): Promise<void> {
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(screenElement(fixture).textContent).toContain(text);
  });
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
  globalThis.history.replaceState({}, '', '/');
});

function emptyModels(request: RequestSeen) {
  expect(request.method).toBe('GET');
  if (request.url === '/api/org/models') return reply(registryRead);
  return reply(emptyProviderRead);
}

async function returnFromWelcomeSetup() {
  globalThis.history.replaceState({}, '', '/org/models?from=welcome&return=https://example.org');
  const fixture = await mount(emptyModels);
  const page = screenElement(fixture);
  const back = page.querySelector('a[href="/welcome"]');
  expect(back?.textContent?.trim()).toBe('Return to welcome');
  expect(page.textContent).toContain('Test a model');
  expect(page.querySelector('dialog[open]')).toBeNull();
}

async function regularModelSettings() {
  globalThis.history.replaceState({}, '', '/org/models');
  const fixture = await mount(emptyModels);
  const page = screenElement(fixture);
  expect(page.querySelector('a[href="/welcome"]')).toBeNull();
  expect(page.textContent).toContain('Choose who can use each model');
}

it('returns to welcome after model setup without submitting a test', returnFromWelcomeSetup);
it('keeps regular model settings independent of welcome', regularModelSettings);

async function firstChatDefaultOnSecondConnection() {
  const first = provider('first', 'First connection');
  first.status = 'connected_not_tested';
  const second = provider('second', 'Second connection');
  second.status = 'ready';
  second.enabledModels = ['gpt-6.1-sol'];
  const providers = { ...emptyProviderRead, rows: [first, second] };
  const bindings = { expectedProviderSequence: 12, rows: [], chatDefault: null };
  const drain = { revision: 2, sequence: 0, expectedProviderSequence: 13,
    draining: false, enabled: false };
  const posts: RequestSeen[] = [];
  const receipt: ProviderSample = { status: 'appended', revision: 2, sequence: 13 };
  function serve(request: RequestSeen): Response {
    if (request.method === 'POST') {
      posts.push(request);
      return reply(receipt);
    }
    if (request.url === '/api/org/providers') {
      return reply(providers);
    }
    if (request.url === '/api/org/models') {
      return reply(registryRead);
    }
    if (request.url.endsWith('/bindings')) {
      return reply(bindings);
    }
    if (request.url.endsWith('/drain')) {
      return reply(drain);
    }
    throw new Error(`Unexpected request: ${request.url}`);
  }
  const fixture = await mount(serve);
  expect(screenElement(fixture).querySelectorAll('.provider-row')).toHaveLength(2);
  clickButton(fixture, 'Select chat default');
  await waitForText(fixture, 'Chat default saved.');
  expect(posts).toHaveLength(1);
  const post = posts[0];
  if (!post) {
    throw new Error('Expected a chat default command');
  }
  expect(post.url).toBe('/api/org/providers/second/bindings');
  const command = readRecord(post.body);
  const firstChoice = { action: 'select_chat_default',
    model: 'gpt-6.1-sol', expectedRevision: 2, expectedProviderSequence: 12,
    expectedBindingSequence: 0 };
  expect(command).toMatchObject(firstChoice);
}
it('creates the chat default on the second connection when only it has models',
  firstChatDefaultOnSecondConnection);

it('opens overview evidence at the named provider', async () => {
  globalThis.history.replaceState({}, '', '/org/models?provider=second');
  const fixture = await mount(request => {
    if (request.url === '/api/org/providers') {
      return reply({ ...emptyProviderRead, rows: [
        provider('first', 'Primary'), provider('second', 'Backup'),
      ] });
    }
    if (request.url === '/api/org/models') return reply(registryRead);
    throw new Error(`Unexpected request: ${request.url}`);
  });
  const rows = screenElement(fixture).querySelectorAll('.provider-row');
  expect(rows).toHaveLength(1);
  expect(rows[0]?.getAttribute('data-provider-id')).toBe('second');
  expect(rows[0]?.textContent).toContain('Backup');
});

it('refreshes a healthy list without announcing a failure', async () => {
  let reads = 0;
  const fixture = await mount(request => {
    if (request.url === '/api/org/providers') {
      reads += 1;
      return reply({ ...emptyProviderRead, rows: [provider('one', 'Primary')] });
    }
    if (request.url === '/api/org/models') return reply(registryRead);
    throw new Error(`Unexpected request: ${request.url}`);
  });

  clickButton(fixture, 'Refresh');
  expect(screenElement(fixture).querySelector('[role="status"]')?.textContent)
    .toContain('Refreshing providers.');
  await settle(fixture);
  await waitForText(fixture, 'Providers and models loaded.');

  expect(reads).toBe(2);
  expect(screenElement(fixture).textContent).toContain('Primary');
  expect(screenElement(fixture).textContent).not.toContain('could not be loaded');
  expect(screenElement(fixture).querySelector('[role="status"]')?.textContent)
    .toContain('Providers and models loaded.');
});

it('submits the provider name once when Enter is pressed in the field', async () => {
  const commands: SeenProviderCommand[] = [];
  const fixture = await mount(request => {
    if (request.url === '/api/org/providers' && request.method === 'GET') {
      return reply(emptyProviderRead);
    }
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.url === '/api/org/providers' && request.method === 'POST') {
      commands.push(readRecord(request.body));
      const created = commands.at(-1);
      return reply({ status: 'appended', providerId: created?.['providerId'], revision: 1,
        operation: 'provider.created', sequence: 1, changeId: 'create-one' });
    }
    if (request.url.includes('/changes/')) {
      const created = commands.at(-1);
      return reply({ status: 'appended', providerId: created?.['providerId'], revision: 1,
        operation: 'provider.created', sequence: 1, changeId: created?.['commandId'],
        projection: { content: 'current', iam: 'current' } });
    }
    if (request.url.startsWith('/api/org/providers/')) {
      const created = commands.at(-1);
      return reply({ rows: [provider(String(created?.['providerId']), String(created?.['name']))] });
    }
    throw new Error(`Unexpected request: ${request.url}`);
  });

  clickButton(fixture, 'Connect a provider');
  const anthropic = screenElement(fixture).querySelector<HTMLInputElement>(
    'dialog[open] input[value="anthropic"]');
  anthropic?.click();
  await settle(fixture);
  expect(screenElement(fixture).querySelector('dialog[open]')?.textContent)
    .toContain('Anthropic cannot run member chats yet');
  screenElement(fixture).querySelector<HTMLInputElement>('dialog[open] input[value="openai"]')
    ?.click();
  await settle(fixture);
  await submitNameWithEnter(fixture, 'Primary');
  await settle(fixture);
  await waitForText(fixture, 'Step 2 of 6');
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('provider-step-title'));

  clickDialogButton(fixture, 'Back');
  await settle(fixture);
  clickDialogButton(fixture, 'Cancel');
  await settle(fixture);
  clickButton(fixture, 'Connect a provider');
  await submitNameWithEnter(fixture, 'Secondary');
  await settle(fixture);
  await waitForText(fixture, 'Step 2 of 6');

  expect(commands).toHaveLength(2);
  expect(commands[0]).toMatchObject({ action: 'create', name: 'Primary' });
  expect(commands[1]).toMatchObject({ action: 'create', name: 'Secondary' });
  expect(commands[0]?.['commandId']).not.toBe(commands[1]?.['commandId']);
  expect(screenElement(fixture).textContent).toContain('Step 2 of 6');
  const labels = screenElement(fixture).querySelectorAll('.steps > span');
  const names: string[] = [];
  for (const label of labels)
    names.push((label.textContent ?? '').trim());
  expect(names).toEqual(['1provider', '2key', '3verify', '4models', '5access', '6summary']);
});

async function submitNameWithEnter(fixture: ComponentFixture<ModelRegistryComponent>, value: string):
Promise<void> {
  const name = field(fixture, 'provider-name');
  name.value = value;
  name.dispatchEvent(new Event('input', { bubbles: true }));
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true,
    cancelable: true }));
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true,
    cancelable: true }));
  await settle(fixture);
}

it('keeps typed key text after a lost reply and clears it after Check status confirms save',
  async () => {
    let keyPosts = 0;
    let initialReads = 0;
    const fixture = await mount(request => {
      if (request.url === '/api/org/providers' && request.method === 'GET') {
        initialReads += 1;
        const rows = initialReads === 1 ? [provider('one', 'Primary')] : [];
        return reply({ ...emptyProviderRead, rows });
      }
      if (request.url === '/api/org/models') return reply(registryRead);
      if (request.url.endsWith('/key') && request.method === 'POST') {
        keyPosts += 1;
        return reply({ status: 'unavailable' }, 503);
      }
      if (request.url.endsWith('/changes/key-save')) {
        return reply({ status: 'appended', providerId: 'one', revision: 3,
          operation: 'provider.key_saved', sequence: 3, changeId: 'saved-key',
          projection: { content: 'current', iam: 'current' }, currentRevision: 3,
          verificationValid: false });
      }
      if (request.url === '/api/org/providers/one') {
        return reply({ rows: [{ ...provider('one', 'Primary'), revision: 3,
          saved: { changeId: 'saved-key', time: '2026-10-07T09:00:00.000Z', revision: 3,
            outcome: 'recorded' } }] });
      }
      throw new Error(`Unexpected request: ${request.url}`);
    });

    clickButton(fixture, 'Replace key');
    const secret = 'private-test-token-never-echo';
    const key = field(fixture, 'replace-provider-key');
    key.value = secret;
    key.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    clickDialogButton(fixture, 'Replace key');
    await settle(fixture);
    await waitForText(fixture, 'The key outcome is unknown');

    key.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true,
      cancelable: true }));
    await settle(fixture);
    expect(keyPosts).toBe(1);
    expect(field(fixture, 'replace-provider-key').type).toBe('password');
    expect(field(fixture, 'replace-provider-key').value === secret).toBe(true);
    expect(screenElement(fixture).textContent).not.toContain(secret);
    expect(screenElement(fixture).querySelector('[role="status"]')?.textContent)
      .toContain('could not tell whether key save was recorded');
    const reference = screenElement(fixture).querySelector('code')?.textContent?.trim();
    expect(reference).toBeTruthy();
    const commandStatusUrl = `/api/org/providers/one/changes/${reference}`;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, _options?: RequestInit) => {
      const url = requestUrl(input);
      if (url === commandStatusUrl) {
        return Promise.resolve(reply({ status: 'appended', providerId: 'one', revision: 3,
          operation: 'provider.key_saved', sequence: 3, changeId: reference,
          projection: { content: 'current', iam: 'current' }, currentRevision: 3,
          verificationValid: false }));
      }
      if (url === '/api/org/providers/one') {
        return Promise.resolve(reply({ rows: [{ ...provider('one', 'Primary'), revision: 3,
          saved: { changeId: 'saved-key', time: '2026-10-07T09:00:00.000Z', revision: 3,
            outcome: 'recorded' } }] }));
      }
      return Promise.resolve(reply(registryRead));
    });
    clickDialogButton(fixture, 'Check status');
    await settle(fixture);
    await waitForText(fixture, 'Key save confirmed.');

    expect(keyPosts).toBe(1);
    expect(field(fixture, 'replace-provider-key').value).toBe('');
    expect(screenElement(fixture).textContent).not.toContain(secret);
    expect(localStorage.length).toBe(0);
  });

it('lets a second provider open while the first provider has an unknown key save', async () => {
  const statusReads: string[] = [];
  const fixture = await mount(request => {
    if (request.url === '/api/org/providers' && request.method === 'GET') {
      return reply({ ...emptyProviderRead, rows: [provider('one', 'First'), provider('two', 'Second')] });
    }
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.url.endsWith('/key') && request.method === 'POST') {
      return reply({ status: 'unavailable' }, 503);
    }
    if (request.url.includes('/changes/')) {
      statusReads.push(request.url);
      return reply({ status: 'not_found' }, 404);
    }
    if (request.url === '/api/org/providers/two') {
      return reply({ rows: [provider('two', 'Second')] });
    }
    throw new Error(`Unexpected request: ${request.url}`);
  });

  const firstAction = screenElement(fixture).querySelector('.row-action');
  if (!(firstAction instanceof HTMLButtonElement)) throw new Error('First provider key action is missing');
  firstAction.click();
  fixture.detectChanges();
  const firstKey = field(fixture, 'replace-provider-key');
  firstKey.value = 'first-key';
  firstKey.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
  clickDialogButton(fixture, 'Replace key');
  await settle(fixture);
  await waitForText(fixture, 'The key outcome is unknown');
  clickDialogButton(fixture, 'Cancel');
  fixture.detectChanges();

  const secondRow = [...screenElement(fixture).querySelectorAll('.provider-row')]
    .find(row => row.textContent?.includes('Second'));
  if (!secondRow) throw new Error('Second provider row is missing');
  const secondAction = secondRow.querySelector('.row-action');
  if (!(secondAction instanceof HTMLButtonElement)) throw new Error('Second provider action is missing');
  expect(secondAction.disabled).toBe(false);
  secondAction.click();
  await settle(fixture);

  expect(statusReads).toEqual([]);
  expect(screenElement(fixture).querySelector('dialog[open]')?.textContent).toContain('Second');
});

it('keeps typed key text when the server refuses a save', async () => {
  const fixture = await mount(request => {
    if (request.url === '/api/org/providers' && request.method === 'GET') {
      return reply({ ...emptyProviderRead, rows: [provider('one', 'Primary')] });
    }
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.url.endsWith('/key') && request.method === 'POST') {
      return reply({ status: 'refused' }, 400);
    }
    throw new Error(`Unexpected request: ${request.url}`);
  });

  clickButton(fixture, 'Replace key');
  const secret = 'typed-value-kept-after-refusal';
  const key = field(fixture, 'replace-provider-key');
  key.value = secret;
  key.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
  clickDialogButton(fixture, 'Replace key');
  await settle(fixture);
  await waitForText(fixture, 'The key was refused. Check the value.');

  expect(field(fixture, 'replace-provider-key').type).toBe('password');
  expect(field(fixture, 'replace-provider-key').value === secret).toBe(true);
  expect(screenElement(fixture).textContent).not.toContain(secret);
  expect(screenElement(fixture).textContent).toContain('The key was refused. Check the value.');
});

it.each([403, 404])('uses clear key-save wording for server response %s', async status => {
  const state = scenario();
  state.responseStatus = status;
  const fixture = await openScenario(state);
  clickButton(fixture, 'Replace key');
  const secret = 'fixture-key-kept-after-refusal';
  const key = field(fixture, 'replace-provider-key');
  key.value = secret;
  key.dispatchEvent(new Event('input', { bubbles: true }));
  await fixture.componentInstance['store'].replaceKey();
  await settle(fixture);
  const message = status === 403 ? 'The server refused this key save'
    : 'The server could not find this provider';
  const statusMessage = status === 403 ? 'The server refused this change' : message;
  expect(fixture.componentInstance['store'].replaceKeyError()).toContain(message);
  expect(screenElement(fixture).querySelector('dialog[open] [role="status"]')?.textContent)
    .toContain(statusMessage);
  expect(field(fixture, 'replace-provider-key').value).toBe(secret);
  expect(screenElement(fixture).textContent).not.toContain(secret);
});


it('keeps one provider after Back, an attempted name edit and Next', async () => {
  const commands: SeenProviderCommand[] = [];
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.method === 'POST') {
      commands.push(readRecord(request.body));
      return reply({ status: 'appended', revision: 1 });
    }
    if (request.url.includes('/changes/')) {
      return reply({ status: 'appended', operation: 'provider.created',
        projection: { content: 'current', iam: 'current' } });
    }
    if (request.url.startsWith('/api/org/providers/')) {
      const created = commands.at(-1);
      return reply({ rows: [provider(String(created?.['providerId']), 'Primary')] });
    }
    return reply(emptyProviderRead);
  });
  clickButton(fixture, 'Connect a provider');
  await submitNameWithEnter(fixture, 'Primary');
  clickDialogButton(fixture, 'Back');
  await settle(fixture);
  expect(field(fixture, 'provider-name').readOnly).toBe(true);
  await submitNameWithEnter(fixture, 'Edited name');
  await settle(fixture);
  expect(commands).toHaveLength(1);
  expect(screenElement(fixture).querySelector('dialog[open]')?.textContent)
    .toContain('Step 2 of 6');
});

const statusLabels = [
  ['needs_key', 'Needs a key'],
  ['saved_unverified', 'Saved, not verified'],
  ['connected_not_tested', 'Connected, not tested'],
  ['ready', 'Model answered'],
  ['model_test_fail', 'Model test failed'],
  ['model_test_unknown', 'Model test outcome unknown'],
  ['model_test_outcome_unknown', 'Model test outcome unknown'],
  ['model_test_budget_refused', 'Model test refused by budget'],
];

it.each(statusLabels)('shows server status %s as %s', async (status, label) => {
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    return reply({ ...emptyProviderRead, rows: [{ ...provider('one', 'Primary'), status }] });
  });
  expect(screenElement(fixture).querySelector('.verification-fact')?.textContent).toBe(label);
});

it('keeps the key saved time after a refresh with a later load time', async () => {
  let reads = 0;
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    reads += 1;
    return reply({ ...emptyProviderRead, loadedAt: reads === 1
      ? '2026-10-07T09:00:00.000Z' : '2026-10-07T10:00:00.000Z',
      rows: [provider('one', 'Primary')] });
  });
  clickButton(fixture, 'Refresh');
  await settle(fixture);
  expect(reads).toBe(2);
  expect(screenElement(fixture).querySelector('.connection-fact')?.textContent).toContain('08:00');
  expect(screenElement(fixture).querySelector('.connection-fact')?.textContent).not.toContain('10:00');
});

it('returns focus to the row action after cancelling key replacement', async () => {
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    return reply({ ...emptyProviderRead, rows: [provider('one', 'Primary')] });
  });
  const action = screenElement(fixture).querySelector('.row-action');
  if (!(action instanceof HTMLButtonElement)) throw new Error('Missing row action');
  const bounds = [new DOMRect()];
  function item(index: number): DOMRect | null {
    return bounds[index] ?? null;
  }
  const rectangles = Object.assign(bounds, { item });
  vi.spyOn(action, 'getClientRects').mockReturnValue(rectangles);
  action.focus();
  action.click();
  await settle(fixture);
  clickDialogButton(fixture, 'Cancel');
  await settle(fixture);
  expect(document.activeElement).toBe(action);
});


it('prevents a native key form submit from putting the key in a URL', async () => {
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    return reply({ ...emptyProviderRead, rows: [provider('one', 'Primary')] });
  });
  clickButton(fixture, 'Replace key');
  const form = field(fixture, 'replace-provider-key').closest('form');
  if (!form) throw new Error('Missing key form');
  const event = new Event('submit', { bubbles: true, cancelable: true });
  form.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
});

type Scenario = {
  row: ProviderRow;
  posts: RequestSeen[];
  reads: RequestSeen[];
  statusOutcome: string;
  directOutcome: string;
  responseStatus: number;
  refusalReason?: string;
  priceTableId: string;
};

function scenario(): Scenario {
  return { row: provider('one', 'Primary'), posts: [], reads: [], statusOutcome: 'pass',
    directOutcome: 'pass', responseStatus: 200, priceTableId: 'price-one' };
}

function serveScenario(state: Scenario): RequestHandler {
  return function serve(request: RequestSeen): Response {
    if (request.method === 'POST') {
      state.posts.push(request);
      if (state.responseStatus !== 200) {
        return reply({ status: 'refused', reason: state.refusalReason }, state.responseStatus);
      }
      const body = readRecord(request.body);
      const fact = { changeId: String(body['commandId']), attemptId: String(body['commandId']),
        time: '2026-10-07T09:02:00Z', revision: state.row.revision,
        outcome: state.directOutcome, model: 'gpt-6.1-sol' };
      if (body['action'] === 'reachability') state.row.reachable = fact;
      if (body['action'] === 'test' || body['action'] === 'skip') state.row.modelAnswer = fact;
      return reply({ status: 'appended', changeId: body['commandId'] });
    }
    state.reads.push(request);
    if (request.url === '/api/org/models') {
      return reply({ ...registryRead, priceTableId: state.priceTableId });
    }
    if (request.url === '/api/org/providers') {
      return reply({ ...emptyProviderRead, rows: [state.row] });
    }
    if (request.url.includes('/changes/')) {
      return reply({ status: 'appended', outcome: state.statusOutcome });
    }
    return reply({ rows: [state.row] });
  };
}

async function openScenario(state: Scenario): Promise<ComponentFixture<ModelRegistryComponent>> {
  const fixture = await mount(serveScenario(state));
  const opener = screenElement(fixture).querySelector('.provider-row-main');
  if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing provider opener');
  await fixture.componentInstance['providerAction'](state.row, opener);
  await settle(fixture);
  return fixture;
}

function makeReachable(state: Scenario): void {
  state.row.reachable = { changeId: 'reachable', time: '2026-10-07T08:30:00Z',
    revision: state.row.revision, outcome: 'pass' };
}

function giveConsent(fixture: ComponentFixture<ModelRegistryComponent>): void {
  const checkbox = screenElement(fixture).querySelector('.consent-row input');
  if (!(checkbox instanceof HTMLInputElement)) throw new Error('Missing consent');
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change', { bubbles: true }));
  fixture.detectChanges();
}

function runControl(fixture: ComponentFixture<ModelRegistryComponent>): HTMLButtonElement | null {
  return screenElement(fixture).querySelector<HTMLButtonElement>('.price-warning button.primary');
}

it.each(['reachability', 'skip', 'test'] as const)(
  'sends exactly the real verify body for %s', async action => {
    const state = scenario();
    if (action !== 'reachability') makeReachable(state);
    const fixture = await openScenario(state);
    if (action === 'test') {
      await settle(fixture);
      giveConsent(fixture);
      await fixture.componentInstance['store'].runModelTest();
    } else if (action === 'skip') {
      await fixture.componentInstance['store'].skipModelTest();
    } else {
      await fixture.componentInstance['store'].runReachability();
    }
    expect(state.posts).toHaveLength(1);
    const { commandId, ...command } = readRecord(state.posts[0]?.body ?? '');
    expect(commandId).toEqual(expect.any(String));
    const expected: Omit<SeenProviderCommand, 'commandId'> = {
      action, expectedRevision: state.row.revision,
    };
    if (action === 'test')
    {
      expected.model = 'gpt-6.1-sol';
      expected.priceTableId = 'price-one';
      expected.consent = true;
    }
    expect(command).toEqual(expected);
    expect(state.posts[0]?.url).toBe('/api/org/providers/one/verify');
  });

it.each(['pass', 'fail', 'budget_refused'])(
  'consumes one consent after %s and requires a new tick before a further test', async outcome => {
    const state = scenario();
    makeReachable(state);
    state.directOutcome = outcome;
    const fixture = await openScenario(state);
    await settle(fixture);
    giveConsent(fixture);
    const first = fixture.componentInstance['store'].runModelTest();
    const second = fixture.componentInstance['store'].runModelTest();
    await Promise.all([first, second]);
    await settle(fixture);
    await fixture.componentInstance['store'].runModelTest();
    expect(state.posts).toHaveLength(1);
    expect(fixture.componentInstance['store'].modelTestConsent()).toBeUndefined();
    expect(runControl(fixture)).toBeNull();
    clickDialogButton(fixture, 'Test again');
    await settle(fixture);
    expect(runControl(fixture)?.disabled).toBe(true);
    giveConsent(fixture);
    await fixture.componentInstance['store'].runModelTest();
    expect(state.posts).toHaveLength(2);
  });

it('clears consent before a priced test refused because the price changed', async () => {
  const state = scenario();
  makeReachable(state);
  state.responseStatus = 409;
  const fixture = await openScenario(state);
  await settle(fixture);
  giveConsent(fixture);
  await fixture.componentInstance['store'].runModelTest();
  await settle(fixture);
  expect(state.posts).toHaveLength(1);
  expect(fixture.componentInstance['store'].modelTestConsent()).toBeUndefined();
  expect(runControl(fixture)?.disabled).toBe(true);
});

it('clears consent when the tariff changes or a different provider opens', async () => {
  const state = scenario();
  makeReachable(state);
  const fixture = await openScenario(state);
  await settle(fixture);
  giveConsent(fixture);
  state.priceTableId = 'price-two';
  await fixture.componentInstance['store'].load();
  await settle(fixture);
  expect(runControl(fixture)?.disabled).toBe(true);
  expect(fixture.componentInstance['store'].modelTestConsent()).toBeUndefined();
  giveConsent(fixture);
  fixture.componentInstance['store'].closeSetup();
  await settle(fixture);
  state.row = { ...state.row, providerId: 'two', name: 'Second' };
  await fixture.componentInstance['store'].load();
  await settle(fixture);
  const opener = screenElement(fixture).querySelector('.provider-row-main');
  if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing opener');
  await fixture.componentInstance['providerAction'](state.row, opener);
  await settle(fixture);
  expect(runControl(fixture)?.disabled).toBe(true);
});

it.each(['outcome_unknown', 'unknown'])(
  'keeps an unfinished %s test locked and Check status only reads', async outcome => {
    const state = scenario();
    makeReachable(state);
    state.responseStatus = 503;
    state.statusOutcome = outcome;
    const fixture = await openScenario(state);
    await settle(fixture);
    giveConsent(fixture);
    await fixture.componentInstance['store'].runModelTest();
    await fixture.componentInstance['store'].checkVerificationStatus('one');
    await settle(fixture);
    expect(fixture.componentInstance['store'].resultKind()).toBe('unknown');
    expect(screenElement(fixture).querySelector('dialog[open]')?.textContent)
      .toContain('Usage is still unconfirmed');
    expect(fixture.componentInstance['store'].pendingChecks()['one']?.commandId).toBeTruthy();
    await fixture.componentInstance['store'].runModelTest();
    await fixture.componentInstance['store'].skipModelTest();
    await fixture.componentInstance['store'].runReachability();
    expect(state.posts).toHaveLength(1);
    expect(runControl(fixture)).toBeNull();
    const back = screenElement(fixture).querySelector<HTMLButtonElement>(
      'dialog[open] .sheet-actions .button.secondary');
    expect(back?.disabled).toBe(true);
    expect(state.reads.at(-1)?.method).toBe('GET');
    state.statusOutcome = 'pass';
    await fixture.componentInstance['store'].checkVerificationStatus('one');
    expect(fixture.componentInstance['store'].pendingChecks()['one']).toBeUndefined();
  });

it('keeps the lock after a 200 receipt followed by an unknown provider fact', async () => {
  const state = scenario();
  makeReachable(state);
  state.directOutcome = 'unknown';
  const fixture = await openScenario(state);
  await settle(fixture);
  giveConsent(fixture);
  await fixture.componentInstance['store'].runModelTest();
  await settle(fixture);
  expect(fixture.componentInstance['store'].resultKind()).toBe('unknown');
  expect(fixture.componentInstance['store'].pendingChecks()['one']).toBeDefined();
  expect(runControl(fixture)).toBeNull();
  await fixture.componentInstance['store'].runModelTest();
  expect(state.posts).toHaveLength(1);
});

it.each(['anthropic', 'openai'] as const)(
  'moves past unchanged models for %s without sending a command', async kind => {
    const state = scenario();
    state.row.provider = kind;
    makeReachable(state);
    const fixture = await openScenario(state);
    fixture.componentInstance['store'].nextStep();
    await settle(fixture);
    clickDialogButton(fixture, 'Next');
    await settle(fixture);
    expect(state.posts).toHaveLength(0);
    expect(fixture.componentInstance['store'].step()).toBe('access');
    expect(screenElement(fixture).querySelector('.provider-list')?.textContent).toContain('Primary');
  });

it.each([400, 409, 403])('announces command refusal %s inside the modal and keeps data',
  async status => {
    const state = scenario();
    state.responseStatus = status;
    const fixture = await openScenario(state);
    await fixture.componentInstance['store'].runReachability();
    await settle(fixture);
    expect(screenElement(fixture).querySelector('dialog[open] [role="status"]')?.textContent)
      .toContain(status === 403 ? 'The server refused this change' : status === 409
        ? 'Provider settings changed' : 'Provider check was refused');
    expect(screenElement(fixture).querySelector('.provider-list')?.textContent).toContain('Primary');
    expect(fixture.componentInstance['store'].loadState()).toBe('ready');
    if (status === 403) expect(state.reads.some(isProviderListRead)).toBe(true);
  });

function isProviderListRead(request: RequestSeen): boolean {
  return request.url === '/api/org/providers' && request.method === 'GET';
}

it('offers a single paid request without reading a quote or reserving a fee', async () => {
  const state = scenario();
  makeReachable(state);
  const fixture = await openScenario(state);
  expect(screenElement(fixture).querySelector('.price-warning')?.textContent)
    .toContain('We’ll record the cost after the provider reports usage.');
  expect(runControl(fixture)?.disabled).toBe(true);
  function readsVerification(request: RequestSeen) {
    return request.url.includes('/verify');
  }
  expect(state.reads.some(readsVerification)).toBe(false);
  expect(state.posts).toHaveLength(0);
});

it('shows an unavailable tariff and clears consent when the server refuses the test', async () => {
  const state = scenario();
  makeReachable(state);
  state.responseStatus = 403;
  state.refusalReason = 'unknown_price';
  const fixture = await openScenario(state);
  giveConsent(fixture);
  await fixture.componentInstance['store'].runModelTest();
  await settle(fixture);
  expect(screenElement(fixture).querySelector('dialog[open] [role="status"]')?.textContent)
    .toContain('No price is available');
  expect(fixture.componentInstance['store'].modelTestConsent()).toBeUndefined();
});

it('clears old action messages and references on the next step', async () => {
  const state = scenario();
  const fixture = await openScenario(state);
  await fixture.componentInstance['store'].runReachability();
  await settle(fixture);
  expect(fixture.componentInstance['store'].commandReference()).not.toBe('');
  fixture.componentInstance['store'].nextStep();
  await settle(fixture);
  expect(fixture.componentInstance['store'].commandReference()).toBe('');
  expect(fixture.componentInstance['store'].resultText()).toBe('');
});

it('moves focus to the changed facts when reachability removes its button', async () => {
  const state = scenario();
  const fixture = await openScenario(state);
  const button = screenElement(fixture).querySelector<HTMLButtonElement>('.verify-step button');
  button?.focus();
  await fixture.componentInstance['store'].runReachability();
  await settle(fixture);
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('provider-step-title'));
});

it('lets a lost create start over after Check status says it was not recorded', async () => {
  let posts = 0;
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.method === 'POST') {
      posts += 1;
      return reply({ status: 'unavailable' }, 503);
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return reply(emptyProviderRead);
  });
  clickButton(fixture, 'Connect a provider');
  await submitNameWithEnter(fixture, 'First');
  await fixture.componentInstance['store'].checkCreateStatus(fixture.componentInstance['store'].providerIdDraft());
  await settle(fixture);
  expect(screenElement(fixture).querySelector('dialog[open]')?.textContent).toContain('not recorded');
  clickDialogButton(fixture, 'Start over');
  await settle(fixture);
  expect(fixture.componentInstance['store'].providerIdDraft()).toBe('');
  expect(fixture.componentInstance['store'].commandReference()).toBe('');
  await submitNameWithEnter(fixture, 'Second');
  expect(posts).toBe(2);
});

it('opens a fresh draft after an uncertain create without changing its pending record', async () => {
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.method === 'POST') return reply({ status: 'unavailable' }, 503);
    return reply(emptyProviderRead);
  });
  clickButton(fixture, 'Connect a provider');
  await submitNameWithEnter(fixture, 'First');
  const id = fixture.componentInstance['store'].providerIdDraft();
  const pending = fixture.componentInstance['store'].pendingCreates()[id];
  clickDialogButton(fixture, 'Cancel');
  await settle(fixture);
  clickButton(fixture, 'Connect a provider');
  await settle(fixture);
  expect(fixture.componentInstance['store'].providerIdDraft()).toBe('');
  expect(fixture.componentInstance['store'].pendingCreates()[id]).toEqual(pending);
  expect(screenElement(fixture).querySelector('dialog[open]')?.textContent).not.toContain('First');
});

it.each([401, 403])('clears all protected fields after a provider read returns %s', async status => {
  const state = scenario();
  makeReachable(state);
  const fixture = await openScenario(state);
  await settle(fixture);
  giveConsent(fixture);
  fixture.componentInstance['store'].keyChanged('fixture-value');
  fixture.componentInstance['store'].replacementKeyChanged('fixture-value');
  const refusedRead = function refusedRead(): Promise<Response> {
    return Promise.resolve(reply({ status: 'refused' }, status));
  };
  vi.stubGlobal('fetch', refusedRead);
  await fixture.componentInstance['store'].load();
  await settle(fixture);
  expect(fixture.componentInstance['store'].providers()).toEqual([]);
  expect(fixture.componentInstance['store'].registry()).toEqual([]);
  expect(fixture.componentInstance['store'].routing()).toEqual({});
  expect(fixture.componentInstance['store'].selectedProvider()).toBeUndefined();
  expect(fixture.componentInstance['store'].priceTableId()).toBe('');
  expect(fixture.componentInstance['store'].modelTestConsent()).toBeUndefined();
  expect(fixture.componentInstance['store'].keyDraft()).toBe('');
  expect(fixture.componentInstance['store'].replaceKeyDraft()).toBe('');
  expect(screenElement(fixture).querySelector('dialog[open]')).toBeNull();
});

it('keeps stale rows after a failed refresh and announces the later successful refresh', async () => {
  const state = scenario();
  const fixture = await mount(serveScenario(state));
  const refuseRead = function refuseRead(): Promise<Response> {
    return Promise.resolve(reply({ status: 'unavailable' }, 503));
  };
  vi.stubGlobal('fetch', refuseRead);
  await fixture.componentInstance['store'].load();
  await settle(fixture);
  expect(screenElement(fixture).querySelector('.provider-list')?.textContent).toContain('Primary');
  expect(screenElement(fixture).querySelector('[role="status"]')?.textContent).toContain('Refresh failed');
  const serve = serveScenario(state);
  vi.stubGlobal('fetch', function healthyRead(input: RequestInfo | URL): Promise<Response> {
    return Promise.resolve(serve({ url: requestUrl(input), method: 'GET', body: '' }));
  });
  await fixture.componentInstance['store'].load();
  await settle(fixture);
  expect(screenElement(fixture).querySelector('[role="status"]')?.textContent)
    .toContain('Providers and models loaded');
  expect(screenElement(fixture).querySelectorAll('.page-actions button')[0]?.textContent)
    .toContain('Refresh');
});

it('keeps model choices as typed after a lost save and blocks another selection command', async () => {
  const state = scenario();
  makeReachable(state);
  state.responseStatus = 503;
  const fixture = await openScenario(state);
  fixture.componentInstance['store'].nextStep();
  await settle(fixture);
  const checkbox = screenElement(fixture).querySelector('.model-choice input');
  if (!(checkbox instanceof HTMLInputElement)) throw new Error('Missing model choice');
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event('change', { bubbles: true }));
  await fixture.componentInstance['store'].saveModels();
  await fixture.componentInstance['store'].saveModels();
  await settle(fixture);
  expect(checkbox.checked).toBe(true);
  expect(fixture.componentInstance['store'].selectedModels()).toEqual(['gpt-6.1-sol']);
  expect(fixture.componentInstance['store'].pendingModels()['one']).toBeDefined();
  expect(state.posts).toHaveLength(1);
});

it('never shows an empty list before the first successful read', async () => {
  const refuse = function refuse(): Promise<Response> {
    return Promise.resolve(reply({ status: 'unavailable' }, 503));
  };
  vi.stubGlobal('fetch', refuse);
  TestBed.configureTestingModule({ imports: [ModelRegistryComponent] });
  const fixture = TestBed.createComponent(ModelRegistryComponent);
  fixture.detectChanges();
  await waitForText(fixture, 'Provider data is unavailable');
  expect(screenElement(fixture).textContent).not.toContain('No providers saved');
  expect(screenElement(fixture).querySelectorAll('button')
    .length).toBeGreaterThan(0);
});

it('moves focus to the row action when a status receipt removes Check status', async () => {
  const state = scenario();
  const fixture = await mount(serveScenario(state));
  const modelAnswer = {
    changeId: 'check-one', revision: 2, outcome: 'unknown', time: '2026-10-07T09:00:00Z',
  };
  const pending = { ...state.row, modelAnswer };
  fixture.componentInstance['store'].restoreUnfinishedChecks([pending]);
  fixture.detectChanges();
  const status = screenElement(fixture).querySelector<HTMLButtonElement>('.row-pending button');
  if (!status) throw new Error('Missing row status button');
  status.focus();
  status.click();
  await settle(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(document.activeElement).toBe(screenElement(fixture).querySelector('.row-action'));
  });
});

it('lets an unrecorded key replacement start over only after the status read', async () => {
  const state = scenario();
  state.responseStatus = 503;
  const serve = serveScenario(state);
  const fixture = await mount(request => {
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    return serve(request);
  });
  clickButton(fixture, 'Replace key');
  const key = field(fixture, 'replace-provider-key');
  key.value = 'fixture-value';
  key.dispatchEvent(new Event('input', { bubbles: true }));
  await fixture.componentInstance['store'].replaceKey();
  await fixture.componentInstance['store'].checkKeyStatus('one', true);
  await settle(fixture);
  expect(fixture.componentInstance['store'].pendingKeys()['one']?.notRecorded).toBe(true);
  clickDialogButton(fixture, 'Start over');
  await settle(fixture);
  expect(fixture.componentInstance['store'].pendingKeys()['one']).toBeUndefined();
  expect(field(fixture, 'replace-provider-key').value).toBe('');
  expect(state.posts).toHaveLength(1);
});

it('lets a free check start over after its status was not found', async () => {
  let verificationRequests = 0;
  const fixture = await mount(request => {
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.method === 'POST' && request.url.endsWith('/verify')) {
      verificationRequests += 1;
      if (verificationRequests === 1) return reply({ status: 'unavailable' }, 503);
      return reply({ status: 'appended', changeId: 'second-check' });
    }
    if (request.url.includes('/changes/')) return reply({ status: 'not_found' }, 404);
    if (request.url === '/api/org/providers') {
      return reply({ ...emptyProviderRead, rows: [provider('one', 'Primary')] });
    }
    if (request.method === 'GET' && request.url.endsWith('/verify')) {
      return reply({ status: 'pass', attemptId: 'second-check', revision: 2 });
    }
    throw new Error(`Unexpected request: ${request.method} ${request.url}`);
  });
  const row = fixture.componentInstance['store'].providers()[0];
  if (!row) throw new Error('Missing provider');
  const opener = screenElement(fixture).querySelector('.provider-row-main');
  if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing provider opener');
  await fixture.componentInstance['providerAction'](row, opener);
  await fixture.componentInstance['store'].runReachability();
  await fixture.componentInstance['store'].checkVerificationStatus('one');
  await settle(fixture);
  expect(fixture.componentInstance['store'].pendingChecks()['one']?.notRecorded).toBe(true);
  clickDialogButton(fixture, 'Start over');
  expect(fixture.componentInstance['store'].pendingChecks()['one']).toBeUndefined();
  await fixture.componentInstance['store'].runReachability();
  expect(verificationRequests).toBe(2);
});

it('saves a first key at the provider revision returned by the server', async () => {
  const state = scenario();
  delete state.row.saved;
  state.row.revision = 8;
  state.responseStatus = 503;
  const fixture = await openScenario(state);
  fixture.componentInstance['store'].keyChanged('fixture-value');
  await fixture.componentInstance['store'].saveKey();
  expect(state.posts).toHaveLength(1);
  expect(readRecord(state.posts[0]?.body ?? '')['expectedRevision']).toBe(8);
});

it('keeps a recorded model selection locked until its records are current', async () => {
  const state = scenario();
  makeReachable(state);
  let current = false;
  const serve = serveScenario(state);
  const fixture = await mount(request => {
    if (request.url.includes('/changes/')) {
      return reply({ status: 'appended', operation: 'provider.models_selected', revision: state.row.revision,
        projection: { content: current ? 'current' : 'applying', iam: 'current' } });
    }
    return serve(request);
  });
  const opener = screenElement(fixture).querySelector('.provider-row-main');
  if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing opener');
  await fixture.componentInstance['providerAction'](state.row, opener);
  fixture.componentInstance['store'].nextStep();
  fixture.componentInstance['store'].toggleModel('gpt-6.1-sol', true);
  await fixture.componentInstance['store'].saveModels();
  await settle(fixture);
  expect(fixture.componentInstance['store'].pendingModels()['one']).toBeDefined();
  expect(fixture.componentInstance['store'].resultKind()).toBe('applying');
  fixture.componentInstance['store'].previousStep();
  expect(fixture.componentInstance['store'].step()).toBe('models');
  current = true;
  await fixture.componentInstance['store'].checkModelsStatus('one');
  await settle(fixture);
  expect(fixture.componentInstance['store'].pendingModels()['one']).toBeUndefined();
  expect(fixture.componentInstance['store'].step()).toBe('access');
  fixture.componentInstance['store'].nextStep();
  await settle(fixture);
  expect(screenElement(fixture).querySelector('.completion')?.textContent).toContain('Enabled models');
});

it('restores an unknown test lock from the server row when this visit has no local command', async () => {
  const state = scenario();
  makeReachable(state);
  state.statusOutcome = 'unknown';
  state.row.modelAnswer = { changeId: 'recorded-result', attemptId: 'original-test',
    time: '2026-10-07T09:00:00Z', revision: state.row.revision, outcome: 'unknown' };
  state.row.status = 'model_test_unknown';
  const fixture = await mount(serveScenario(state));
  expect(fixture.componentInstance['store'].pendingChecks()['one']?.commandId).toBe('original-test');
  const status = screenElement(fixture).querySelector<HTMLButtonElement>('.row-pending button');
  if (!status) throw new Error('Missing status-only action');
  status.click();
  await settle(fixture);
  expect(state.posts).toHaveLength(0);
  expect(state.reads.at(-1)?.url).toContain('/changes/original-test');
  expect(fixture.componentInstance['store'].pendingChecks()['one']).toBeDefined();
});

it('keeps the same provider open while a confirmed key change reads its updated row', async () => {
  const first = provider('one', 'Primary');
  const second = provider('two', 'Second');
  let readStarted = false;
  let releaseRead: ((response: Response) => void) | undefined;
  function storeRelease(resolve: (response: Response) => void): void {
    releaseRead = resolve;
  }
  const updatedRow = new Promise<Response>(storeRelease);
  function serve(request: RequestSeen): Response | Promise<Response> {
    if (request.url === '/api/org/models') return reply(registryRead);
    if (request.url === '/api/org/providers') {
      return reply({ ...emptyProviderRead, rows: [first, second] });
    }
    if (request.method === 'POST') {
      return reply({ status: 'appended', changeId: 'saved-key' });
    }
    if (request.url.includes('/changes/')) {
      return reply({ status: 'appended', operation: 'provider.key_saved',
        projection: { content: 'current', iam: 'current' } });
    }
    readStarted = true;
    return updatedRow;
  }
  const fixture = await mount(serve);
  clickButton(fixture, 'Replace key');
  const key = field(fixture, 'replace-provider-key');
  key.value = 'fixture-key';
  key.dispatchEvent(new Event('input', { bubbles: true }));
  fixture.detectChanges();
  clickDialogButton(fixture, 'Replace key');
  function readWasStarted(): void {
    fixture.detectChanges();
    expect(readStarted).toBe(true);
  }
  await vi.waitFor(readWasStarted);
  try {
    const cancel = screenElement(fixture).querySelector<HTMLButtonElement>(
      'dialog[open] .sheet-actions button.secondary');
    expect(cancel?.disabled).toBe(true);
    cancel?.click();
    const opener = screenElement(fixture).querySelector('.page-actions .button.primary');
    if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing provider opener');
    fixture.componentInstance['startReplacement'](second, opener);
    expect(fixture.componentInstance['store'].replaceProviderId()).toBe('one');
  } finally {
    releaseRead?.(reply({ rows: [first] }));
    await settle(fixture);
  }
});

type PendingRequestAction = 'create' | 'key' | 'models';
const pendingRequestMessages: Record<PendingRequestAction, string> = {
  create: 'Sending provider name.',
  key: 'Sending key save.',
  models: 'Sending model choices.',
};

async function startPendingRequest(
  action: PendingRequestAction, fixture: ComponentFixture<ModelRegistryComponent>, row: ProviderRow,
): Promise<void> {
  const opener = screenElement(fixture).querySelector('.page-actions .button.primary');
  if (!(opener instanceof HTMLButtonElement)) throw new Error('Missing provider opener');
  if (action === 'create') {
    fixture.componentInstance['openSetup'](opener);
    fixture.componentInstance['store'].nameChanged('New provider');
    fixture.detectChanges();
    await fixture.componentInstance['store'].createProvider();
    return;
  }
  await fixture.componentInstance['providerAction'](row, opener);
  if (action === 'key') {
    fixture.componentInstance['store'].previousStep();
    fixture.componentInstance['store'].keyChanged('fixture-key');
    await fixture.componentInstance['store'].saveKey();
  } else if (action === 'models') {
    fixture.componentInstance['store'].nextStep();
    fixture.componentInstance['store'].toggleModel('gpt-6.1-sol', true);
    await fixture.componentInstance['store'].saveModels();
  }
}

it.each(['create', 'key', 'models'] as const)(
  'announces the pending %s request inside the modal before its reply', async action => {
    const state = scenario();
    makeReachable(state);
    const normalReply = serveScenario(state);
    let sent = false;
    let release: ((response: Response) => void) | undefined;
    function storeRelease(resolve: (response: Response) => void): void {
      release = resolve;
    }
    const pendingReply = new Promise<Response>(storeRelease);
    function serve(request: RequestSeen): Response | Promise<Response> {
      if (request.method === 'POST') {
        sent = true;
        return pendingReply;
      }
      return normalReply(request);
    }
    const fixture = await mount(serve);
    const pending = startPendingRequest(action, fixture, state.row);
    function requestWasSent(): void {
      fixture.detectChanges();
      expect(sent).toBe(true);
    }
    await vi.waitFor(requestWasSent);
    try {
      const status = screenElement(fixture).querySelector('dialog[open] [role="status"]');
      expect(status?.textContent).toContain(pendingRequestMessages[action]);
    } finally {
      release?.(reply({ status: 'unavailable' }, 503));
      await pending;
      await settle(fixture);
    }
  });

function openTestDialog(this: HTMLDialogElement): void {
  this.setAttribute('open', '');
}

function closeTestDialog(this: HTMLDialogElement): void {
  this.removeAttribute('open');
}

function replacesDialogMethodsForAnotherComponent() {
  const dialog = document.createElement('dialog');
  const showModal = vi.fn(openTestDialog);
  const close = vi.fn(closeTestDialog);
  const methods = { showModal, close };
  Object.assign(dialog, methods);
  dialog.showModal();
  expect(showModal).toHaveBeenCalledOnce();
  expect(dialog.open).toBe(true);
  dialog.close();
  expect(close).toHaveBeenCalledOnce();
  expect(dialog.open).toBe(false);
}
it('lets another component replace dialog methods on its own element',
  replacesDialogMethodsForAnotherComponent);

function openConnectionRow(fixture: ComponentFixture<ModelRegistryComponent>): void {
  const row = screenElement(fixture).querySelector('.provider-row-main');
  if (!(row instanceof HTMLButtonElement)) {
    throw new Error('Missing connection row');
  }
  expect(row.disabled).toBe(false);
  row.click();
  fixture.detectChanges();
}

async function followPricedTest(fixture: ComponentFixture<ModelRegistryComponent>) {
  function showsConsent() {
    fixture.detectChanges();
    expect(screenElement(fixture).querySelector('.consent-row input')).toBeInstanceOf(
      HTMLInputElement,
    );
  }
  await vi.waitFor(showsConsent);
  giveConsent(fixture);
  expect(runControl(fixture)?.disabled).toBe(false);
  clickDialogButton(fixture, 'Run priced test');
  await settle(fixture);
}

function verificationFact(outcome: string) {
  return { changeId: 'check-one', attemptId: 'check-one',
    time: '2026-10-07T09:00:00Z', revision: 2, outcome };
}

async function followModelTestAdvice(outcome: string) {
  const state = scenario();
  makeReachable(state);
  state.row.enabledModels = ['gpt-6.1-sol'];
  state.row.status = 'connected_not_tested';
  if (outcome !== 'missing') {
    state.row.modelAnswer = verificationFact(outcome);
    if (outcome !== 'skipped') {
      state.row.status = `model_test_${outcome}`;
    }
  }
  const fixture = await mount(serveScenario(state));
  const page = screenElement(fixture);
  if (outcome === 'budget_refused') {
    expect(page.querySelector('a[href="/org/spending"]')?.textContent).toContain('Spending');
    expect(page.textContent).toContain('Review the budget in Spending');
  }
  if (outcome === 'missing') {
    expect(page.textContent).toContain('Open this connection and run the priced test');
  } else {
    expect(page.textContent).toContain('Select Test again');
  }
  expect(page.textContent).toContain('Agree to one request');
  openConnectionRow(fixture);
  if (outcome !== 'missing') {
    clickDialogButton(fixture, 'Test again');
  }
  await followPricedTest(fixture);
  expect(state.posts).toHaveLength(1);
  const command = readRecord(state.posts[0]!.body);
  expect(command['action']).toBe('test');
}
it.each(['missing', 'fail', 'skipped', 'budget_refused'])(
  'can follow the list instructions for a %s model answer', followModelTestAdvice);

async function followsPendingCheckAdvice(kind: string) {
  const state = scenario();
  state.row.enabledModels = ['gpt-6.1-sol'];
  const pending = verificationFact('outcome_unknown');
  if (kind === 'model') {
    makeReachable(state);
    state.row.modelAnswer = pending;
    state.row.status = 'model_test_outcome_unknown';
  } else {
    state.row.reachable = pending;
  }
  const serve = serveScenario(state);
  function replyWithSettledFact(request: RequestSeen) {
    if (request.url.includes('/changes/')) {
      if (kind === 'model') {
        state.row.modelAnswer = verificationFact('pass');
        state.row.status = 'ready';
      } else {
        makeReachable(state);
        state.row.status = 'connected_not_tested';
      }
    }
    return serve(request);
  }
  const fixture = await mount(replyWithSettledFact);
  const page = screenElement(fixture);
  expect(page.textContent).toContain('Select Check status beside this connection');
  expect(page.querySelector<HTMLButtonElement>('.provider-row-main')?.disabled).toBe(true);
  clickButton(fixture, 'Check status');
  await settle(fixture);
  const changes = '/api/org/providers/one/changes/check-one';
  const request = { method: 'GET', url: changes };
  expect(state.reads).toContainEqual(expect.objectContaining(request));
  expect(state.posts).toHaveLength(0);
  function connectionIsOpenable() {
    fixture.detectChanges();
    expect(page.querySelector<HTMLButtonElement>('.provider-row-main')?.disabled).toBe(false);
  }
  await vi.waitFor(connectionIsOpenable);
}
it.each(['model', 'reachability'])('can follow the list instructions for a pending %s check',
  followsPendingCheckAdvice);

async function followsReachabilityAdvice() {
  const state = scenario();
  state.row.enabledModels = ['gpt-6.1-sol'];
  const fixture = await mount(serveScenario(state));
  const page = screenElement(fixture);
  expect(page.textContent).toContain('Select Check provider reachability');
  openConnectionRow(fixture);
  clickDialogButton(fixture, 'Check provider reachability');
  await settle(fixture);
  expect(state.posts).toHaveLength(1);
  const command = readRecord(state.posts[0]!.body);
  expect(command['action']).toBe('reachability');
}
it('can start a reachability check from the list instructions', followsReachabilityAdvice);

async function followsEnableModelAdvice() {
  const state = scenario();
  makeReachable(state);
  state.row.status = 'connected_not_tested';
  const fixture = await mount(serveScenario(state));
  const page = screenElement(fixture);
  expect(page.textContent).toContain('enable a model on the Models step');
  openConnectionRow(fixture);
  clickDialogButton(fixture, 'Next');
  await settle(fixture);
  expect(page.textContent).toContain('Step 4 of 6');
  const model = page.querySelector('.model-options input');
  expect(model).toBeInstanceOf(HTMLInputElement);
  if (model instanceof HTMLInputElement) {
    expect(model.disabled).toBe(false);
    model.click();
  }
  clickDialogButton(fixture, 'Next');
  await settle(fixture);
  expect(state.posts).toHaveLength(1);
  const command = readRecord(state.posts[0]!.body);
  expect(command['models']).toEqual(['gpt-6.1-sol']);
}
it('can enable the first model from the list instructions', followsEnableModelAdvice);

async function followsUnrecordedReachabilityAdvice() {
  const state = scenario();
  state.row.enabledModels = ['gpt-6.1-sol'];
  state.row.reachable = verificationFact('outcome_unknown');
  const serve = serveScenario(state);
  function serveWithoutReceipt(request: RequestSeen) {
    if (request.url.includes('/changes/')) {
      return reply({ status: 'not_found' }, 404);
    }
    return serve(request);
  }
  const fixture = await mount(serveWithoutReceipt);
  clickButton(fixture, 'Check status');
  await waitForText(fixture, 'Select Start over beside this connection');
  clickButton(fixture, 'Start over');
  openConnectionRow(fixture);
  clickDialogButton(fixture, 'Check provider reachability');
  await settle(fixture);
  expect(state.posts).toHaveLength(1);
}
it('can start over from the provider list after an unrecorded free check',
  followsUnrecordedReachabilityAdvice);

async function followsRecordedFreeCheck(outcome: 'outcome_unknown' | 'unknown') {
  const state = scenario();
  state.row.enabledModels = ['gpt-6.1-sol'];
  state.row.reachable = verificationFact(outcome);
  state.statusOutcome = 'unknown';
  const serve = serveScenario(state);
  function replyWithRecordedResult(request: RequestSeen) {
    if (request.url.includes('/changes/')) {
      state.row.reachable = verificationFact('unknown');
    }
    return serve(request);
  }
  const fixture = await mount(replyWithRecordedResult);
  if (outcome === 'outcome_unknown') {
    clickButton(fixture, 'Check status');
  }
  await waitForText(fixture, 'Select Check provider reachability');
  openConnectionRow(fixture);
  clickDialogButton(fixture, 'Check provider reachability');
  await settle(fixture);
  expect(state.posts).toHaveLength(1);
  const command = readRecord(state.posts[0]!.body);
  expect(command['action']).toBe('reachability');
}
it.each(['outcome_unknown', 'unknown'] as const)(
  'can recheck reachability after reading a recorded unknown result (initial: %s)',
  followsRecordedFreeCheck);

async function closeBeforePricedReceipt()
{
  const state = scenario();
  makeReachable(state);
  const fixture = await openScenario(state);
  await settle(fixture);
  giveConsent(fixture);
  const view = fixture.componentInstance;
  const run = view['store'].runModelTest.bind(view['store']);
  const lost = new Response(null, { status: 503 });
  await expectSinglePaidCheck('one', run, view['store'].modelTestConsent, fixture.destroy.bind(fixture), lost);
}

it('never resends a paid test after leaving Models without a receipt', closeBeforePricedReceipt);
