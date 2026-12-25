import { expectSinglePaidCheck } from '../../../../../../test/support/models/provider-paid-check';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import {
  providerCommand, type SeenProviderCommand,
} from '../../../../../../test/support/models/provider-command.types';
import { OrgOpenAiConnectionComponent } from './org-openai-connection.component';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { requiredButton } from '../../../../../../test/support/models/model-controls';
import type { ProviderRow } from '../../../../../../state/models/providers/requests/provider.types';

type Fixture = ComponentFixture<OrgOpenAiConnectionComponent>;
const time = '2026-12-13T09:00:00Z';
const root = '/api/org/providers';
const key = 'fixture-secret-not-for-display';
const access = { grantsAvailable: true, reason: 'model_access_routes' };
const pass = { changeId: 'change', revision: 2, time, outcome: 'pass' };

function openDialog(this: HTMLDialogElement) { this.setAttribute('open', ''); }
function closeDialog(this: HTMLDialogElement) { this.removeAttribute('open'); }
Object.defineProperty(HTMLDialogElement.prototype, 'showModal',
  { configurable: true, writable: true, value: openDialog });
Object.defineProperty(HTMLDialogElement.prototype, 'close',
  { configurable: true, writable: true, value: closeDialog });

function connection(): ProviderRow {
  return { providerId: 'team', name: 'Main', provider: 'openai', position: 5,
    revision: 2, enabledModels: [], status: 'connected_not_tested', saved: pass, reachable: pass };
}

class Server {
  rows: ProviderRow[] = [];
  calls: string[] = [];
  commands: SeenProviderCommand[] = [];
  listStatus = 200;
  keyStatus = 200;
  testStatus = 200;
  operation = '';
  applying = false;

  fetch(path: string, options?: RequestInit) {
    this.calls.push((options?.method ?? 'GET') + ' ' + path);
    if (options?.method === 'POST') {
      if (typeof options.body !== 'string') throw new Error('Expected a JSON command');
      const body = providerCommand.parse(JSON.parse(options.body));
      this.commands.push(body);
      return this.write(path, body);
    }
    if (path === root) {
      return Response.json({ rows: this.rows, loadedAt: time, access }, { status: this.listStatus });
    }
    if (path === '/api/org/models') {
      const taskRouting = { chat_turn: { model: 'chat-model', reason: 'Chat' } };
      return Response.json({ models: [{ id: 'other' }, { id: 'chat-model' }],
        priceTableId: 'tariff', taskRouting });
    }
    if (path.includes('/changes/')) {
      const projection = { content: 'current', iam: this.applying ? 'applying' : 'current' };
      return Response.json({ status: 'appended', operation: this.operation, projection,
        outcome: 'outcome_unknown' });
    }
    return Response.json({ rows: this.rows });
  }

  private write(path: string, body: SeenProviderCommand) {
    const commandId = String(body['commandId']);
    if (body['action'] === 'create') {
      this.operation = 'provider.created';
      this.rows = [{ providerId: String(body['providerId']), provider: 'openai', name: 'OpenAI',
        revision: 1, position: 1, enabledModels: [], status: 'needs_key' }];
    } else if (path.endsWith('/key')) {
      if (this.keyStatus !== 200) return Response.json({ detail: key }, { status: this.keyStatus });
      this.operation = 'provider.key_saved';
      this.rows[0] = { ...this.rows[0]!, saved: pass, revision: 2, status: 'saved_unverified' };
    } else if (body['action'] === 'reachability') {
      const reachable = { ...pass, attemptId: commandId };
      this.rows[0] = { ...this.rows[0]!, reachable, status: 'connected_not_tested' };
    } else if (body['action'] === 'test') {
      if (this.testStatus !== 200) return Response.json({}, { status: this.testStatus });
      const modelAnswer = { ...pass, attemptId: commandId, model: 'chat-model', settledCents: 1 };
      this.rows[0] = { ...this.rows[0]!, modelAnswer, status: 'ready' };
    }
    return Response.json({ status: 'appended', changeId: commandId });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
});

async function mount(server: Server) {
  vi.stubGlobal('fetch', server.fetch.bind(server));
  TestBed.configureTestingModule({ imports: [OrgOpenAiConnectionComponent] });
  const fixture = TestBed.createComponent(OrgOpenAiConnectionComponent);
  await settle(fixture);
  return fixture;
}

async function settle(fixture: Fixture)
{
  /** Wait for queued provider replies before checking the next dialog state. */
  function afterRender(resolve: () => void): void
  {
    setTimeout(resolve, 0);
  }
  fixture.detectChanges();
  await new Promise<void>(afterRender);
  fixture.detectChanges();
}

async function click(fixture: Fixture, label: string) {
  const button = requiredButton(fixtureElement(fixture), label);
  expect(button.disabled).toBe(false);
  button.click();
  await settle(fixture);
}

async function enterKey(fixture: Fixture) {
  await click(fixture, 'Connect OpenAI');
  const input = fixtureElement(fixture).querySelector<HTMLInputElement>('dialog input');
  expect(input?.type).toBe('password');
  input!.value = key;
  input!.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  await click(fixture, 'Save and check key');
}

function consent(fixture: Fixture) {
  const field = fixtureElement(fixture).querySelector<HTMLInputElement>('input[type=checkbox]');
  field!.click();
  fixture.detectChanges();
}

function expectCommand(command: SeenProviderCommand, expected: Omit<SeenProviderCommand, 'commandId'>) {
  const { commandId, ...body } = command;
  expect(commandId).toEqual(expect.any(String));
  expect(body).toEqual(expected);
}

it('saves the key only to its own endpoint and asks before one paid test', async () => {
  const server = new Server();
  const fixture = await mount(server);
  const page = fixtureElement(fixture);
  expect(server.calls).toEqual(['GET ' + root]);
  expect(page.textContent).toContain('Organisation OpenAI');
  await enterKey(fixture);
  expect(page.querySelector('input[type=password]')).toBeNull();
  expect(page.textContent).not.toContain(key);
  expect(server.commands).toHaveLength(3);
  const id = server.rows[0]!.providerId;
  expect(server.commands[0]).toMatchObject({ action: 'create', provider: 'openai' });
  expectCommand(server.commands[1]!, { key, expectedRevision: 1 });
  expect(server.calls).toContain('POST ' + root + '/' + id + '/key');
  expectCommand(server.commands[2]!, { action: 'reachability', expectedRevision: 2 });
  expect(requiredButton(page, 'Test OpenAI').disabled).toBe(true);
  consent(fixture);
  const changed = vi.fn();
  fixture.componentInstance.spendingChanged.subscribe(changed);
  const test = requiredButton(page, 'Test OpenAI');
  test.click();
  test.click();
  await settle(fixture);
  expect(server.commands).toHaveLength(4);
  expect(changed).toHaveBeenCalledOnce();
  expectCommand(server.commands[3]!, { action: 'test', model: 'chat-model', consent: true,
    expectedRevision: 2, priceTableId: 'tariff' });
  expect(page.textContent).toContain('OpenAI answered');
  expect(page.querySelector('dialog a')?.getAttribute('href')).toBe('/org/models?provider=' + id);
});

it('waits for access to apply before sending a key', async () => {
  const server = new Server();
  server.applying = true;
  const fixture = await mount(server);
  await enterKey(fixture);
  expect(server.commands).toHaveLength(1);
  server.applying = false;
  await click(fixture, 'Check status');
  expect(server.commands).toHaveLength(3);
  expect(server.commands[1]?.['key']).toBe(key);
});

it('clears key input and reads status after a lost reply without sending it again', async () => {
  const server = new Server();
  server.keyStatus = 503;
  const fixture = await mount(server);
  await enterKey(fixture);
  const page = fixtureElement(fixture);
  expect(page.textContent).not.toContain(key);
  expect(page.querySelector('input[type=password]')).toBeNull();
  await click(fixture, 'Check status');
  expect(server.commands).toHaveLength(2);
});

it('does not retry a paid test with unknown outcome or replace an existing key', async () => {
  const server = new Server();
  server.rows = [connection()];
  server.testStatus = 503;
  const fixture = await mount(server);
  await click(fixture, 'Verify OpenAI');
  consent(fixture);
  await click(fixture, 'Test OpenAI');
  const before = server.calls.length;
  fixture.componentInstance.refresh();
  await settle(fixture);
  expect(server.calls).toHaveLength(before);
  await click(fixture, 'Check status');
  expect(server.commands).toHaveLength(1);
  expect(fixtureElement(fixture).querySelector('input[type=password]')).toBeNull();
});

it('keeps shared key controls out of a denied session', async () => {
  const server = new Server();
  server.listStatus = 403;
  const page = fixtureElement(await mount(server));
  expect(page.textContent).not.toContain('Connect OpenAI');
  expect(page.querySelector('button')).toBeNull();
  expect(page.querySelector('a')).toBeNull();
});

it('offers advanced setup for multiple connections without guessing which key to use', async () => {
  const server = new Server();
  server.rows = [connection(), { ...connection(), providerId: 'two' }];
  const page = fixtureElement(await mount(server));
  expect(page.textContent).toContain('2 connections');
  expect(page.querySelector('a')?.getAttribute('href')).toBe('/org/models');
  expect(server.commands).toEqual([]);
});

it('clears an entered key when access expires during the save', async () => {
  const server = new Server();
  server.keyStatus = 401;
  const fixture = await mount(server);
  await enterKey(fixture);
  const page = fixtureElement(fixture);
  expect(page.textContent).toContain('Sign in again');
  expect(page.textContent).not.toContain(key);
  expect(page.querySelector('input')).toBeNull();
  expect(fixture.componentInstance['store'].keyDraft()).toBe('');
  expect(server.commands).toHaveLength(2);
});

it('keeps a ready connection separate from retired and unrelated providers', async () => {
  const server = new Server();
  server.rows = [
    { ...connection(), providerId: 'old', status: 'retired' },
    { ...connection(), providerId: 'other', provider: 'anthropic' },
    { ...connection(), status: 'ready', modelAnswer: pass },
  ];
  const page = fixtureElement(await mount(server));
  expect(page.textContent).toContain('Connected and verified');
  expect(page.querySelector('a')?.getAttribute('href')).toBe('/org/models?provider=team');
  expect(server.calls).toEqual(['GET ' + root]);
});

async function closeDuringPaidCheck()
{
  const server = new Server();
  server.rows = [connection()];
  const fixture = await mount(server);
  await click(fixture, 'Verify OpenAI');
  consent(fixture);
  const changed = vi.fn();
  fixture.componentInstance.spendingChanged.subscribe(changed);
  const view = fixture.componentInstance;
  const run = view['store'].runModelTest.bind(view['store']);
  const receipt = Response.json({ status: 'appended', changeId: 'late' });
  await expectSinglePaidCheck('team', run, view['store'].modelTestConsent, fixture.destroy.bind(fixture), receipt);
  expect(changed).not.toHaveBeenCalled();
}

it('sends one paid check and ignores a late receipt after leaving Spending', closeDuringPaidCheck);
