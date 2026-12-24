import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import { ModelRegistryComponent } from '../model-registry.component';

function showDialog(this: HTMLDialogElement): void { this.setAttribute('open', ''); }
function closeDialog(this: HTMLDialogElement): void { this.removeAttribute('open'); }
Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true,
  writable: true, value: showDialog });
Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true,
  writable: true, value: closeDialog });

const time = '2026-10-14T09:00:00Z';
const model = 'gpt-6.1-sol';
const unavailable = { status: 'not_available_yet' };
const registry = { models: [{ id: model }, { id: 'gpt-6-astra' }], priceTableId: 'price-one', taskRouting: {
  chat_turn: { model, reason: 'Chat' }, demanding_task: { model: 'gpt-6-astra', reason: 'Hard' },
} };
const provider = { providerId: 'first', provider: 'openai', name: 'Primary', revision: 2,
  position: 2, enabledModels: [model], status: 'saved_unverified' };
const providers = { rows: [provider], loadedAt: time,
  access: { grantsAvailable: true, reason: 'model_access_routes' } };
const grant = { granteeKind: 'team', granteeId: 'sales', displayName: 'Sales', source: 'group',
  state: 'granted', eventId: 'grant-one', eventTime: time, sequence: 4, projection: 'current' };
const access = { modelId: model, expectedSequence: 4, loadedAt: time, canManage: true,
  grants: [grant], grantTotal: 1, explanations: { configuredUses: unavailable },
  availability: { registrySupported: true, selectedConnection: unavailable,
    enabledModel: unavailable, connection: unavailable, key: unavailable,
    verification: unavailable }, projection: { content: 'current', sequence: 4 } };
const binding = { providerId: 'first', revision: 2, changedBy: 'owner', kind: 'assistant',
  dependantId: 'helper', task: 'chat_turn', expectedProviderSequence: 2,
  previousBindingSequence: 0, state: 'active', model, assistantCount: 1 };

type Handler = (path: string) => Response | Promise<Response>;

function requestPath(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

async function mount(handler: Handler): Promise<ComponentFixture<ModelRegistryComponent>> {
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const path = requestPath(input);
    return Promise.resolve(handler(path));
  });
  TestBed.configureTestingModule({ imports: [ModelRegistryComponent] });
  const fixture = TestBed.createComponent(ModelRegistryComponent);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(fixture.componentInstance['store'].loadState()).toBe('ready');
  });
  return fixture;
}

function ordinary(path: string): Response {
  if (path === '/api/org/providers') return Response.json(providers);
  if (path === '/api/org/models') return Response.json(registry);
  if (path === '/api/assistants') return Response.json({ rows: [{ assistantId: 'helper', name: 'Helper' }] });
  if (path.endsWith('/bindings')) return Response.json({ rows: [binding] });
  if (path.endsWith('/access')) return Response.json(access);
  throw new Error(`Unexpected GET: ${path}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
  TestBed.resetTestingModule();
});

it('shows enabled registry rows, route words, grant sources and the registry footer', async () => {
  const seen: string[] = [];
  const fixture = await mount(path => {
    seen.push(path);
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('Sales');
  });
  const table = page.querySelector('.model-table');
  expect(table?.textContent).toContain('OpenAI · Primary');
  expect(table?.textContent).toContain('chat turn');
  expect(table?.textContent).toContain('group');
  expect(table?.textContent).toContain('⚠ Enabled · not usable by Helper');
  expect(table?.textContent).toContain('Showing 1 of 2 registry models');
  expect(seen.filter(path => path.endsWith('/access'))).toEqual([`/api/org/models/${model}/access`]);
  expect(seen.filter(path => path.endsWith('/bindings'))).toEqual(['/api/org/providers/first/bindings']);
});

it('keeps complete emptiness separate from provider emptiness', async () => {
  const fixture = await mount(path => {
    if (path === '/api/org/providers') return Response.json({ ...providers, rows: [] });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  expect(page.textContent).toContain('No providers saved');
  expect(page.textContent).toContain('No usable models');
  expect(page.textContent).toContain('The registry lists 2 models.');
  expect(page.textContent).not.toContain('Nobody can use');
});

it('calls Anthropic unsupported without counting OpenAI registry models for it', async () => {
  const fixture = await mount(path => {
    if (path === '/api/org/providers') {
      const anthropic = { ...provider, provider: 'anthropic', enabledModels: [] };
      return Response.json({ ...providers, rows: [anthropic] });
    }
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  expect(page.querySelector('.provider-list')?.textContent).toContain('No supported models');
  expect(page.querySelector('.provider-list')?.textContent).not.toContain('0 enabled of 2');
  expect(page.textContent).toContain('No usable models');
});

it('marks incomplete grants as unchecked and never invents an assistant name', async () => {
  const fixture = await mount(path => {
    if (path.endsWith('/access')) return Response.json({ ...access, grants: [], grantTotal: 2 });
    if (path === '/api/assistants') return Response.json({ rows: [] });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('Assistant access not checked');
  });
  expect(page.querySelector('.model-table')?.textContent).toContain('Showing 0 of 2');
  expect(page.querySelector('.model-table')?.textContent).not.toContain('Helper');
});

it.each(['/bindings', '/api/assistants'])('marks a failed %s read as unchecked',
  async failedPath => {
    const fixture = await mount(path => {
      if (path.endsWith(failedPath)) return Response.json({}, { status: 503 });
      return ordinary(path);
    });
    const page = fixtureElement(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('.model-table')?.textContent)
        .toContain('Assistant access not checked');
    });
    expect(page.querySelector('.model-table')?.textContent).not.toContain('not usable by');
  });

it('does not guess a name when a configured assistant has none in the reply', async () => {
  const fixture = await mount(path => {
    if (path === '/api/assistants') return Response.json({ rows: [{ assistantId: 'helper' }] });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent)
      .toContain('Assistant access not checked');
  });
  expect(page.querySelector('.model-table')?.textContent).not.toContain('not usable by');
});

it('hides revoked rows and only says No audience for a complete list', async () => {
  const revoked = { ...grant, state: 'revoked' };
  const fixture = await mount(path => {
    if (path.endsWith('/access')) return Response.json({ ...access, grants: [revoked] });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('No audience');
  });
  expect(page.querySelector('.model-table')?.textContent).not.toContain('Sales');
});

it('keeps an applying empty grant list unchecked', async () => {
  const fixture = await mount(path => {
    if (path.endsWith('/access')) {
      return Response.json({ ...access, grants: [], grantTotal: 0,
        projection: { content: 'applying', sequence: 4 } });
    }
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('Still updating');
  });
  const content = page.querySelector('.model-table')?.textContent ?? '';
  expect(content).toContain('Assistant access not checked');
  expect(content).not.toContain('No audience');
  expect(content).not.toContain('not usable by');
});

it('shows No audience for a current empty grant list', async () => {
  const fixture = await mount(path => {
    if (path.endsWith('/access')) {
      return Response.json({ ...access, grants: [], grantTotal: 0 });
    }
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('No audience');
  });
  expect(page.querySelector('.model-table')?.textContent).not.toContain('Still updating');
});

it('labels direct and assistant grants and an applying row from the access reply', async () => {
  const direct = { ...grant, granteeKind: 'member', granteeId: 'alice',
    displayName: 'Alice', source: 'direct', projection: 'applying' };
  const assistant = { ...grant, granteeKind: 'assistant', granteeId: 'helper',
    displayName: 'Helper', source: 'assistant' };
  const fixture = await mount(path => {
    if (path.endsWith('/access')) {
      return Response.json({ ...access, grants: [direct, assistant], grantTotal: 2 });
    }
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('Alice (direct)');
  });
  expect(page.querySelector('.model-table')?.textContent).toContain('Helper (assistant)');
  expect(page.querySelector('.model-table')?.textContent).toContain('applying');
});

it.each(['own', 'default'])('warns for a named assistant using the %s binding', async kind => {
  const selected = kind === 'own' ? binding : { ...binding, kind: 'silo_default',
    dependantId: 'silo' };
  const fixture = await mount(path => {
    if (path.endsWith('/bindings')) return Response.json({ rows: [selected] });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('not usable by Helper');
  });
});

it.each(['paused', 'granted'])('keeps Enabled for %s assistant access', async caseName => {
  const fixture = await mount(path => {
    if (caseName === 'paused' && path.endsWith('/bindings')) {
      return Response.json({ rows: [{ ...binding, state: 'paused' }] });
    }
    if (caseName === 'granted' && path.endsWith('/access')) {
      const assistantGrant = { ...grant, granteeKind: 'assistant', granteeId: 'helper',
        displayName: 'Helper', source: 'assistant' };
      return Response.json({ ...access, grants: [grant, assistantGrant], grantTotal: 2 });
    }
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    const content = page.querySelector('.model-table')?.textContent ?? '';
    expect(content).toContain('✓ Enabled');
    expect(content).not.toContain('Assistant access not checked');
  });
  expect(page.querySelector('.model-table')?.textContent).not.toContain('not usable');
});

it('does not clear assistant access when a default covers an unnamed personal assistant',
  async () => {
    const defaultBinding = { ...binding, kind: 'silo_default', dependantId: 'silo',
      assistantCount: 2 };
    const assistantGrant = { ...grant, granteeKind: 'assistant', granteeId: 'helper',
      displayName: 'Helper', source: 'assistant' };
    const fixture = await mount(path => {
      if (path.endsWith('/bindings')) return Response.json({ rows: [defaultBinding] });
      if (path.endsWith('/access')) {
        return Response.json({ ...access, grants: [assistantGrant], grantTotal: 1 });
      }
      return ordinary(path);
    });
    const page = fixtureElement(fixture);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('.model-table')?.textContent)
        .toContain('Assistant access not checked');
    });
    expect(page.querySelector('.model-table')?.textContent).not.toContain('not usable by');
  });

it('keeps a loaded row after a failed refresh and locks provider actions', async () => {
  let fail = false;
  const methods: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL, options?: RequestInit) => {
    const path = requestPath(input);
    methods.push(options?.method ?? 'GET');
    if (fail && path === '/api/org/providers') return Response.json({}, { status: 503 });
    return ordinary(path);
  });
  TestBed.configureTestingModule({ imports: [ModelRegistryComponent] });
  const fixture = TestBed.createComponent(ModelRegistryComponent);
  fixture.detectChanges();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(fixture.componentInstance['store'].loadState()).toBe('ready');
  });
  fail = true;
  const page = fixtureElement(fixture);
  const refresh = page.querySelector('.page-actions button');
  if (!(refresh instanceof HTMLButtonElement)) throw new Error('Refresh is missing');
  refresh.click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.textContent).toContain('Showing the last data loaded at');
  });
  expect(page.querySelector('.model-table')?.textContent).toContain(model);
  const providerRow = page.querySelector('.provider-row-main');
  if (!(providerRow instanceof HTMLButtonElement)) throw new Error('Provider row is missing');
  expect(providerRow.disabled).toBe(true);
  expect(methods.every(method => method === 'GET')).toBe(true);
});

it.each([401, 403])('clears every row on a %s while another new read is pending', async code => {
  let deny = false;
  let releaseBinding: ((reply: Response) => void) | undefined;
  const fixture = await mount(path => {
    if (deny && path.endsWith('/bindings')) {
      return new Promise<Response>(resolve => { releaseBinding = resolve; });
    }
    if (deny && path.endsWith('/access')) return Response.json({}, { status: code });
    return ordinary(path);
  });
  const page = fixtureElement(fixture);
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')?.textContent).toContain('Sales');
  });
  deny = true;
  const refresh = page.querySelector('.page-actions button');
  if (!(refresh instanceof HTMLButtonElement)) throw new Error('Refresh is missing');
  refresh.click();
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(page.querySelector('.model-table')).toBeNull();
  });
  releaseBinding?.(Response.json({ rows: [binding] }));
  await Promise.resolve();
  fixture.detectChanges();
  expect(page.textContent).not.toContain('Sales');
  expect(page.textContent).not.toContain('Helper');
  expect(fixture.componentInstance['store'].loadState()).toBe(code === 401 ? 'access' : 'forbidden');
});

it('has one loading announcement, no sample rows and returns focus after Access closes',
  async () => {
    let finishProviders: ((reply: Response) => void) | undefined;
    let finishRegistry: ((reply: Response) => void) | undefined;
    let accessReads = 0;
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const path = requestPath(input);
      if (path === '/api/org/providers') {
        return new Promise<Response>(resolve => { finishProviders = resolve; });
      }
      if (path === '/api/org/models') {
        return new Promise<Response>(resolve => { finishRegistry = resolve; });
      }
      if (path.endsWith('/access')) accessReads++;
      return ordinary(path);
    });
    TestBed.configureTestingModule({ imports: [ModelRegistryComponent] });
    const fixture = TestBed.createComponent(ModelRegistryComponent);
    fixture.detectChanges();
    const page = fixtureElement(fixture);
    expect(page.querySelectorAll('.provider-page > [role="status"]')).toHaveLength(1);
    expect(page.querySelector('.model-table')).toBeNull();
    finishProviders?.(Response.json(providers));
    finishRegistry?.(Response.json(registry));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('.model-table')).not.toBeNull();
    });
    const opener = page.querySelector('.model-table .model-access');
    if (!(opener instanceof HTMLButtonElement)) throw new Error('Access is missing');
    // Give jsdom a layout box so the browser's focus return can be checked.
    const box = opener.getBoundingClientRect();
    function boxAt(index: number): DOMRect | null { return index === 0 ? box : null; }
    const boxes = Object.assign([box], { item: boxAt });
    vi.spyOn(opener, 'getClientRects').mockReturnValue(boxes);
    opener.focus();
    opener.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(page.querySelector('dialog[open]')).not.toBeNull();
    });
    const back = page.querySelector('dialog[open] button.back');
    if (!(back instanceof HTMLButtonElement)) throw new Error('Back is missing');
    back.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(document.activeElement).toBe(opener);
      expect(accessReads).toBe(3);
    });
  });

/** A malformed binding cannot prove that a named assistant lacks access. */
async function ignoresMalformedBinding()
{
  function read(path: string)
  {
    if (path.endsWith('/bindings'))
    {
      const invalid = { ...binding, assistantCount: '1' };
      return Response.json({ rows: [invalid] });
    }
    return ordinary(path);
  }
  const fixture = await mount(read);
  const page = fixtureElement(fixture);
  function checkedAccess()
  {
    fixture.detectChanges();
    const table = page.querySelector('.model-table');
    expect(table?.textContent).toContain('Sales');
    expect(table?.textContent).toContain('Assistant access not checked');
    expect(table?.textContent).not.toContain('not usable by Helper');
  }
  await vi.waitFor(checkedAccess);
}

it('requires a checked assistant count before warning about a model', ignoresMalformedBinding);

/** Simulate a body that finishes reading after a different request has refused access. */
async function ignoresLateGrants()
{
  const refusal = deferredReply();
  const grants = deferredReply();
  let reading = false;
  class DelayedGrants extends Response
  {
    override async json()
    {
      reading = true;
      await grants.promise;
      return access;
    }
  }
  function read(path: string)
  {
    if (path.endsWith('/access'))
      return new DelayedGrants();
    if (path.endsWith('/bindings'))
      return refusal.promise;
    return ordinary(path);
  }
  const fixture = await mount(read);
  const page = fixtureElement(fixture);
  function readingGrants()
  {
    expect(reading).toBe(true);
  }
  await vi.waitFor(readingGrants);
  refusal.release(Response.json({}, { status: 403 }));
  function refused()
  {
    fixture.detectChanges();
    expect(fixture.componentInstance['store'].loadState()).toBe('forbidden');
  }
  await vi.waitFor(refused);
  grants.release(Response.json(access));
  await fixture.whenStable();
  fixture.detectChanges();
  expect(page.querySelector('.model-table')).toBeNull();
  expect(page.textContent).not.toContain('Sales');
  expect(page.textContent).not.toContain('Helper');
}

it('never restores permissions when a grant list finishes after a refusal', ignoresLateGrants);

/** Read only OpenAI models in the registry and keep the registry’s display order. */
async function choosesEnabledModels()
{
  const other = 'gpt-6-astra';
  const mixedRegistry = { ...registry, models: [{ id: model }, { id: other }, { id: 'excluded' }] };
  const first = { ...provider, enabledModels: [other, 'removed', model] };
  const second = { ...provider, providerId: 'second', enabledModels: [other] };
  const unused = { ...provider, providerId: 'unused', enabledModels: ['removed'] };
  const unsupported = {
    ...provider, providerId: 'unsupported', provider: 'anthropic', enabledModels: ['excluded'],
  };
  const mixed = { ...providers, rows: [first, second, unused, unsupported] };
  const checked: string[] = [];
  function read(path: string)
  {
    if (path === '/api/org/providers')
      return Response.json(mixed);
    if (path === '/api/org/models')
      return Response.json(mixedRegistry);
    if (path.endsWith('/access') || path.endsWith('/bindings'))
      checked.push(path);
    if (path === '/api/org/models/gpt-6-astra/access')
      return Response.json({ ...access, modelId: other });
    return ordinary(path);
  }
  const fixture = await mount(read);
  const page = fixtureElement(fixture);
  function confirmedGrants()
  {
    fixture.detectChanges();
    const table = page.querySelector('.model-table');
    expect(table?.textContent).toContain('Sales');
  }
  await vi.waitFor(confirmedGrants);
  const labels = page.querySelectorAll('.model-identity strong');
  expect(labels).toHaveLength(2);
  expect(labels.item(0).textContent).toBe('gpt-6.1-sol');
  expect(labels.item(1).textContent).toBe('gpt-6-astra');
  expect(checked).toEqual([
    '/api/org/models/gpt-6.1-sol/access',
    '/api/org/models/gpt-6-astra/access',
    '/api/org/providers/first/bindings',
    '/api/org/providers/second/bindings',
  ]);
}

it('checks enabled models in registry order and skips unsupported connections', choosesEnabledModels);
