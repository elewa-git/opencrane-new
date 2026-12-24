import { TestBed } from '@angular/core/testing';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import type { MockInstance } from 'vitest';
import { exampleAccount } from '../../../../../../test/support/shell/account-fixture';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { AccountBudgetComponent } from './account-budget.component';
import { AccountScreenComponent } from '../../profile/account-screen.component';
import { BrowserSessionStore } from '../../../../../../state/identity/browser-session.store';
import { SOCKET_FACTORY, type SocketLike } from '../../../../../../state/connection/socket-factory';

let socket: SocketLike | undefined;
let sent = vi.fn();
const socketProvider = { provide: SOCKET_FACTORY, useValue: createSocket };
const summary = {
  limitCents: 2000, usedCents: 43, leftCents: 1957,
  resetAt: '2027-01-01T00:00:00.000Z',
  models: [{ model: 'gpt-6.1-sol', usedCents: 40 }, { model: 'gpt-6-luna', usedCents: 3 }],
};

function createSocket(): SocketLike {
  sent = vi.fn();
  socket = { readyState: 1, onopen: null, onmessage: null, onclose: null,
    onerror: null, send: sent, close: vi.fn() };
  return socket;
}

function reply(input: RequestInfo | URL): Promise<Response> {
  const body = input === '/api/account' ? exampleAccount : { status: 'unavailable' };
  return Promise.resolve(Response.json(body));
}

function receive(budget: MemberBudget): void
{
  const message = { type: 'context', topic: 'chat-context',
    data: { memberId: 'alice', assistantId: 'personal-alice' }, budget };
  const messageOptions = { data: JSON.stringify(message) };
  const messageEvent = new MessageEvent('message', messageOptions);
  socket?.onmessage?.(messageEvent);
  TestBed.tick();
}

async function mount(serve = reply) {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(serve);
  const testModule = { imports: [AccountScreenComponent], providers: [socketProvider] };
  TestBed.configureTestingModule(testModule);
  const fixture = TestBed.createComponent(AccountScreenComponent);
  fixture.detectChanges();
  function opened(): void {
    fixture.detectChanges();
    expect(socket).toBeDefined();
  }
  await vi.waitFor(opened);
  const openEvent = new Event('open');
  socket?.onopen?.(openEvent);
  TestBed.tick();
  const root = fixtureElement(fixture);
  return { fixture, root, fetchSpy };
}

function cleanup(): void {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  socket = undefined;
}
afterEach(cleanup);

it('hides the previous member’s budget immediately and refuses late updates', () => {
  TestBed.configureTestingModule({ imports: [AccountBudgetComponent], providers: [socketProvider] });
  const fixture = TestBed.createComponent(AccountBudgetComponent);
  fixture.componentRef.setInput('memberId', 'alice');
  fixture.detectChanges();
  socket?.onopen?.(new Event('open'));
  TestBed.tick();
  receive(summary);
  expect(fixture.componentInstance.budget()).toEqual(summary);
  const root = fixtureElement(fixture);
  expect(root.textContent).not.toContain('€19.57 left');
  expect(root.textContent).toContain('€0.43');
  receive({ ...summary, limitCents: 0, leftCents: 0 });
  fixture.detectChanges();
  expect(root.querySelector('meter')).toBeNull();
  expect(root.textContent).toContain('€0.00');
  expect(root.textContent).not.toContain('€0.00 left');
  fixture.componentRef.setInput('memberId', 'bob');
  fixture.detectChanges();
  expect(fixture.componentInstance.budget()).toBeUndefined();
  receive(summary);
  expect(fixture.componentInstance.budget()).toBeUndefined();
});

async function showsLiveBudget(): Promise<void> {
  const { fixture, root } = await mount();
  const subscription = { type: 'subscribe', topic: 'chat-context', budget: true };
  const subscriptionText = JSON.stringify(subscription);
  expect(sent).toHaveBeenCalledWith(subscriptionText);
  receive(summary);
  fixture.detectChanges();
  expect(root.textContent).toContain('Monthly budget');
  expect(root.textContent).toContain('Your provider sets separate usage limits.');
  const meter = root.querySelector('meter');
  expect(meter?.getAttribute('aria-label')).toBe('Monthly budget remaining');
  expect(meter?.getAttribute('aria-valuetext')).toBe('€19.57 left of €20.00');
  expect(meter?.max).toBe(2000);
  expect(meter?.value).toBe(1957);
  expect(root.textContent).toContain('€20.00');
  expect(root.textContent).toContain('€0.43');
  expect(root.textContent).toContain('€19.57');
  expect(root.textContent).toContain('gpt-6.1-sol');
  expect(root.textContent).toContain('€0.40');
  expect(root.textContent).toContain('gpt-6-luna');
  expect(root.textContent).toContain('€0.03');
  expect(root.textContent).toContain('1 January 2027');
  expect(root.textContent).toContain('Only reported charges count');
  const updatedSummary = { ...summary, usedCents: 50, leftCents: 1950 };
  receive(updatedSummary);
  fixture.detectChanges();
  expect(root.textContent).toContain('€0.50');
  expect(root.textContent).toContain('€19.50 left');
  expect(meter?.value).toBe(1950);
  expect(meter?.getAttribute('aria-valuetext')).toBe('€19.50 left of €20.00');
  expect(root.textContent).not.toContain('€0.43');
}
it('shows one monthly budget card and updates amounts without reloading Account',
  showsLiveBudget);

function closeBudgetSocket(): void {
  const refusalOptions = { code: 1008 };
  const closeEvent = new CloseEvent('close', refusalOptions);
  socket?.onclose?.(closeEvent);
}

function expectPrivateContentCleared(root: HTMLElement): void {
  expect(root.textContent).not.toContain('alex@example.test');
  expect(root.textContent).not.toContain('€20.00');
  expect(root.querySelector('oc-account-budget')).toBeNull();
  expect(root.querySelector('oc-chatgpt-connection')).toBeNull();
}

async function clearsRefusedBudget(status: number, message: string): Promise<void> {
  const { fixture, root, fetchSpy } = await mount();
  const noLimitSummary = {
    ...summary, limitCents: null, leftCents: null, usedCents: 0, models: [],
  };
  receive(noLimitSummary);
  fixture.detectChanges();
  expect(root.textContent).toContain('No limit set');
  expect(root.textContent).toContain('Ask an owner');
  expect(root.querySelector('meter')).toBeNull();
  receive(summary);
  fixture.detectChanges();

  const pending = deferredReply();
  fetchSpy.mockReturnValueOnce(pending.promise);
  closeBudgetSocket();
  expectPrivateContentCleared(root);
  expect(root.textContent).toContain('Checking your account');
  expect(fetchSpy).toHaveBeenNthCalledWith(3, '/api/account', expect.anything());
  receive(summary);
  expectPrivateContentCleared(root);

  pending.release(Response.json(exampleAccount, { status }));
  await vi.waitFor(() => expect(root.textContent).toContain(message));
  expectPrivateContentCleared(root);
  expect(Boolean(root.querySelector('a[href="/"]'))).toBe(status === 401);
  expect(fetchSpy).toHaveBeenCalledTimes(3);
  if (status === 200) {
    root.querySelector('button')?.click();
    await vi.waitFor(() => expect(root.textContent).toContain('alex@example.test'));
    expect(fetchSpy).toHaveBeenNthCalledWith(4, '/api/account', expect.anything());
  }
}

const refusalOutcomes: [number, string][] = [
  [401, 'Your session expired'],
  [403, 'You cannot access this account'],
  [200, "Couldn't load your account"],
];
it.each(refusalOutcomes)('clears the full view on budget refusal and checks once for HTTP %s',
  clearsRefusedBudget);

async function handlesEmptyAndUnknownBalances(): Promise<void> {
  const { fixture, root } = await mount();
  receive({ ...summary, usedCents: 2000, leftCents: 0 });
  fixture.detectChanges();
  expect(root.querySelector('meter')?.value).toBe(0);
  expect(root.textContent).toContain('€0.00 left');
  receive({ ...summary, limitCents: 0, leftCents: 0 });
  fixture.detectChanges();
  expect(root.querySelector('meter')).toBeNull();
  expect(root.textContent).toContain('€0.00 left');
  expect(root.textContent).not.toContain('No limit set');
  receive({ ...summary, leftCents: null });
  fixture.detectChanges();
  expect(root.querySelector('meter')).toBeNull();
  expect(root.textContent).not.toContain('€0.00 left');
}
it('shows zero remaining and draws a meter only for a known balance and positive limit',
  handlesEmptyAndUnknownBalances);

function changeVisibility(visibility: MockInstance<() => DocumentVisibilityState>,
  state: DocumentVisibilityState): void {
  visibility.mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

it('rebinds the private cards after a tab switch, even if the previous person’s reply arrives late',
  async () => {
    const delayedAccount = deferredReply();
    const delayedSession = deferredReply();
    const secondAccount = { ...exampleAccount, name: 'Bailey', email: 'bailey@example.test' };
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    let accountReads = 0;

    function serve(input: RequestInfo | URL): Promise<Response> {
      if (input === '/auth/me') return delayedSession.promise;
      if (input === '/api/account') {
        accountReads += 1;
        if (accountReads === 2) return delayedAccount.promise;
        return Promise.resolve(Response.json(accountReads === 1 ? exampleAccount : secondAccount));
      }
      const email = accountReads === 1 ? 'alex-plan@example.test' : 'bailey-plan@example.test';
      return Promise.resolve(Response.json({ status: 'connected', email }));
    }

    const { fixture, root, fetchSpy } = await mount(serve);
    receive(summary);
    await vi.waitFor(() => expect(root.textContent).toContain('alex-plan@example.test'));
    expect(root.textContent).toContain('alex@example.test');
    expect(root.textContent).toContain('€20.00');
    const oldSocket = socket;
    if (!oldSocket) throw new Error('Missing first budget socket');
    const closeOldSocket = vi.spyOn(oldSocket, 'close');
    const oldPlan = root.querySelector('oc-chatgpt-connection');

    changeVisibility(visibility, 'hidden');
    expectPrivateContentCleared(root);
    expect(root.textContent).not.toContain('alex-plan@example.test');
    expect(closeOldSocket).toHaveBeenCalled();
    changeVisibility(visibility, 'visible');
    const accountRequests = fetchSpy.mock.calls.filter(([path]) => path === '/api/account');
    const lateSignal = accountRequests[1]?.[1]?.signal;
    expect(accountReads).toBe(2);
    expectPrivateContentCleared(root);
    changeVisibility(visibility, 'hidden');
    expect(lateSignal?.aborted).toBe(true);

    changeVisibility(visibility, 'visible');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await vi.waitFor(() => expect(root.textContent).toContain('bailey-plan@example.test'));
    expect(accountReads).toBe(3);
    expect(socket).not.toBe(oldSocket);
    expect(root.querySelector('oc-chatgpt-connection')).not.toBe(oldPlan);
    const oldSession = { authenticated: true, user: { name: 'Alex' } };
    delayedSession.release(Response.json(oldSession));
    const session = TestBed.inject(BrowserSessionStore);
    await vi.waitFor(() => expect(session.acceptsPrivateFrames()).toBe(true));
    socket?.onopen?.(new Event('open'));
    TestBed.tick();
    const newSummary = { ...summary, limitCents: 3000, leftCents: 2957 };
    receive(newSummary);
    expect(root.textContent).toContain('€30.00');

    const staleResponse = Response.json(exampleAccount);
    const parseStaleResponse = vi.spyOn(staleResponse, 'json');
    delayedAccount.release(staleResponse);
    await delayedAccount.promise;
    expect(parseStaleResponse).not.toHaveBeenCalled();
    fixture.detectChanges();
    expect(root.textContent).toContain('bailey@example.test');
    expect(root.textContent).toContain('bailey-plan@example.test');
    expect(root.textContent).toContain('€30.00');
    expect(root.textContent).not.toContain('alex@example.test');
    expect(root.textContent).not.toContain('alex-plan@example.test');
    expect(root.textContent).not.toContain('€20.00');
  });
