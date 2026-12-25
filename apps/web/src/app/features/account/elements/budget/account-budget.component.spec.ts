import { TestBed } from '@angular/core/testing';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import { assert, type MockInstance } from 'vitest';
import {
  AccountEndpoint, exampleAccount, waitForAccountText,
} from '../../../../../../test/support/shell/account-fixture';
import { deferredReply } from '../../../../../../test/support/deferred-reply';
import { AccountBudgetComponent } from './account-budget.component';
import { AccountScreenComponent } from '../../profile/account-screen.component';
import { PlanStatus } from '../../../../../../state/account/plan/chatgpt-connection.types';
import { BrowserSessionStore } from '../../../../../../state/identity/browser-session.store';
import { SOCKET_FACTORY } from '../../../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../../../state/connection/websocket.types';

// Keep the expected wire tags independent of the subscription code under test.
const budgetUpdate = 'context';
const subscribe = 'subscribe';
const firstPlan = 'alex-plan@example.test';
const secondPlan = 'bailey-plan@example.test';

let socket: SocketLike | undefined;
let sent = vi.fn();
const socketProvider = { provide: SOCKET_FACTORY, useValue: createSocket };
const summary = {
  limitCents: 2000, usedCents: 43, leftCents: 1957,
  resetAt: '2027-01-01T00:00:00.000Z',
  models: [{ model: 'gpt-6.1-sol', usedCents: 40 }, { model: 'gpt-6-luna', usedCents: 3 }],
};

function createSocket(): SocketLike
{
  sent = vi.fn();
  socket = { readyState: 1, onopen: null, onmessage: null, onclose: null,
    onerror: null, send: sent, close: vi.fn() };
  return socket;
}

function reply(input: RequestInfo | URL): Promise<Response>
{
  const body = input === AccountEndpoint.Profile ? exampleAccount : { status: PlanStatus.Unavailable };
  return Promise.resolve(Response.json(body));
}

function receive(budget: MemberBudget): void
{
  const message = { type: budgetUpdate, topic: 'chat-context',
    data: { memberId: 'alice', assistantId: 'personal-alice' }, budget };
  const messageOptions = { data: JSON.stringify(message) };
  const messageEvent = new MessageEvent('message', messageOptions);
  socket?.onmessage?.(messageEvent);
  TestBed.tick();
}

async function mount(serve = reply)
{
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(serve);
  const testModule = { imports: [AccountScreenComponent], providers: [socketProvider] };
  TestBed.configureTestingModule(testModule);
  const fixture = TestBed.createComponent(AccountScreenComponent);
  fixture.detectChanges();
  function opened(): void
  {
    fixture.detectChanges();
    assert.isDefined(socket);
  }
  await vi.waitFor(opened);
  const openEvent = new Event('open');
  socket?.onopen?.(openEvent);
  TestBed.tick();
  const root = fixtureElement(fixture);
  return { fixture, root, fetchSpy };
}

function cleanup(): void
{
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  socket = undefined;
}
afterEach(cleanup);

function ignoresLateUpdates()
{
  TestBed.configureTestingModule({ imports: [AccountBudgetComponent], providers: [socketProvider] });
  const fixture = TestBed.createComponent(AccountBudgetComponent);
  fixture.componentRef.setInput('memberId', 'alice');
  fixture.detectChanges();
  socket?.onopen?.(new Event('open'));
  TestBed.tick();
  receive(summary);
  assert.deepEqual(fixture.componentInstance.budget(), summary);
  const root = fixtureElement(fixture);
  assert.notInclude(root.textContent, '€19.57 left');
  assert.include(root.textContent, '€0.43');
  receive({ ...summary, limitCents: 0, leftCents: 0 });
  fixture.detectChanges();
  assert.isNull(root.querySelector('meter'));
  assert.include(root.textContent, '€0.00');
  assert.notInclude(root.textContent, '€0.00 left');
  fixture.componentRef.setInput('memberId', 'bob');
  fixture.detectChanges();
  assert.isUndefined(fixture.componentInstance.budget());
  receive(summary);
  assert.isUndefined(fixture.componentInstance.budget());
}

it('hides the previous member’s budget immediately and refuses late updates',
  ignoresLateUpdates);

async function showsLiveBudget(): Promise<void>
{
  const { fixture, root } = await mount();
  const subscription = { type: subscribe, topic: 'chat-context', budget: true };
  const subscriptionText = JSON.stringify(subscription);
  const requests = expect(sent);
  requests.toHaveBeenCalledWith(subscriptionText);
  receive(summary);
  fixture.detectChanges();
  assert.include(root.textContent, 'Monthly budget');
  assert.include(root.textContent, 'Your provider sets separate usage limits.');
  const meter = root.querySelector('meter');
  assert.strictEqual(meter?.getAttribute('aria-label'), 'Monthly budget remaining');
  assert.strictEqual(meter?.getAttribute('aria-valuetext'), '€19.57 left of €20.00');
  assert.strictEqual(meter?.max, 2000);
  assert.strictEqual(meter?.value, 1957);
  assert.include(root.textContent, '€20.00');
  assert.include(root.textContent, '€0.43');
  assert.include(root.textContent, '€19.57');
  assert.include(root.textContent, 'gpt-6.1-sol');
  assert.include(root.textContent, '€0.40');
  assert.include(root.textContent, 'gpt-6-luna');
  assert.include(root.textContent, '€0.03');
  assert.include(root.textContent, '1 January 2027');
  assert.include(root.textContent, 'Only reported charges count');
  const updatedSummary = { ...summary, usedCents: 50, leftCents: 1950 };
  receive(updatedSummary);
  fixture.detectChanges();
  assert.include(root.textContent, '€0.50');
  assert.include(root.textContent, '€19.50 left');
  assert.strictEqual(meter?.value, 1950);
  assert.strictEqual(meter?.getAttribute('aria-valuetext'), '€19.50 left of €20.00');
  assert.notInclude(root.textContent, '€0.43');
}
it('shows one monthly budget card and updates amounts without reloading Account',
  showsLiveBudget);

function closeBudgetSocket(): void
{
  const refusalOptions = { code: 1008 };
  const closeEvent = new CloseEvent('close', refusalOptions);
  socket?.onclose?.(closeEvent);
}

function expectPrivateContentCleared(root: HTMLElement): void
{
  assert.notInclude(root.textContent, 'alex@example.test');
  assert.notInclude(root.textContent, '€20.00');
  assert.isNull(root.querySelector('oc-account-budget'));
  assert.isNull(root.querySelector('oc-chatgpt-connection'));
}

async function clearsRefusedBudget(status: number, message: string): Promise<void>
{
  const { fixture, root, fetchSpy } = await mount();
  const noLimitSummary = {
    ...summary, limitCents: null, leftCents: null, usedCents: 0, models: [],
  };
  receive(noLimitSummary);
  fixture.detectChanges();
  assert.include(root.textContent, 'No limit set');
  assert.include(root.textContent, 'Ask an owner');
  assert.isNull(root.querySelector('meter'));
  receive(summary);
  fixture.detectChanges();

  const pending = deferredReply();
  fetchSpy.mockReturnValueOnce(pending.promise);
  closeBudgetSocket();
  expectPrivateContentCleared(root);
  assert.include(root.textContent, 'Checking your account');
  const requests = expect(fetchSpy);
  requests.toHaveBeenNthCalledWith(3, '/api/account', expect.anything());
  receive(summary);
  expectPrivateContentCleared(root);

  pending.release(Response.json(exampleAccount, { status }));
  await waitForAccountText(root, message);
  expectPrivateContentCleared(root);
  assert.strictEqual(Boolean(root.querySelector('a[href="/"]')), status === 401);
  assert.lengthOf(fetchSpy.mock.calls, 3);
  if (status === 200)
  {
    const retry = root.querySelector('button');
    retry?.click();
    await waitForAccountText(root, 'alex@example.test');
    const requests = expect(fetchSpy);
    requests.toHaveBeenNthCalledWith(4, '/api/account', expect.anything());
  }
}

const refusalOutcomes: [number, string][] = [
  [401, 'Your session expired'],
  [403, 'You cannot access this account'],
  [200, "Couldn't load your account"],
];
it.each(refusalOutcomes)('clears the full view on budget refusal and checks once for HTTP %s',
  clearsRefusedBudget);

async function handlesEmptyAndUnknownBalances(): Promise<void>
{
  const { fixture, root } = await mount();
  receive({ ...summary, usedCents: 2000, leftCents: 0 });
  fixture.detectChanges();
  assert.strictEqual(root.querySelector('meter')?.value, 0);
  assert.include(root.textContent, '€0.00 left');
  receive({ ...summary, limitCents: 0, leftCents: 0 });
  fixture.detectChanges();
  assert.isNull(root.querySelector('meter'));
  assert.include(root.textContent, '€0.00 left');
  assert.notInclude(root.textContent, 'No limit set');
  receive({ ...summary, leftCents: null });
  fixture.detectChanges();
  assert.isNull(root.querySelector('meter'));
  assert.notInclude(root.textContent, '€0.00 left');
}
it('shows zero remaining and draws a meter only for a known balance and positive limit',
  handlesEmptyAndUnknownBalances);

function changeVisibility(visibility: MockInstance<() => DocumentVisibilityState>,
  state: DocumentVisibilityState): void
{
  visibility.mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

async function rebindsAfterTabSwitch()
{
  const delayedAccount = deferredReply();
  const delayedSession = deferredReply();
  const secondAccount = { ...exampleAccount, name: 'Bailey', email: 'bailey@example.test' };
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('visible');
  let accountReads = 0;

  function serve(input: RequestInfo | URL): Promise<Response>
  {
    if (input === AccountEndpoint.Session)
      return delayedSession.promise;
    if (input === AccountEndpoint.Profile)
    {
      accountReads += 1;
      if (accountReads === 2)
        return delayedAccount.promise;
      return Promise.resolve(Response.json(accountReads === 1 ? exampleAccount : secondAccount));
    }
    const email = accountReads === 1 ? firstPlan : secondPlan;
    return Promise.resolve(Response.json({ status: PlanStatus.Connected, email }));
  }

  const { fixture, root, fetchSpy } = await mount(serve);
  receive(summary);
  await waitForAccountText(root, firstPlan);
  assert.include(root.textContent, 'alex@example.test');
  assert.include(root.textContent, '€20.00');
  const oldSocket = socket;
  if (!oldSocket)
    throw new Error('Missing first budget socket');
  const closeOldSocket = vi.spyOn(oldSocket, 'close');
  const oldPlan = root.querySelector('oc-chatgpt-connection');

  changeVisibility(visibility, 'hidden');
  expectPrivateContentCleared(root);
  assert.notInclude(root.textContent, firstPlan);
  assert.isAbove(closeOldSocket.mock.calls.length, 0);
  changeVisibility(visibility, 'visible');
  function accountRequest([path]: Parameters<typeof fetch>)
  {
    return path === AccountEndpoint.Profile;
  }
  const accountRequests = fetchSpy.mock.calls.filter(accountRequest);
  const lateSignal = accountRequests[1]?.[1]?.signal;
  assert.strictEqual(accountReads, 2);
  expectPrivateContentCleared(root);
  changeVisibility(visibility, 'hidden');
  assert.strictEqual(lateSignal?.aborted, true);

  changeVisibility(visibility, 'visible');
  window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  await waitForAccountText(root, secondPlan);
  assert.strictEqual(accountReads, 3);
  assert.notStrictEqual(socket, oldSocket);
  assert.notStrictEqual(root.querySelector('oc-chatgpt-connection'), oldPlan);
  const oldSession = { authenticated: true, user: { name: 'Alex' } };
  delayedSession.release(Response.json(oldSession));
  const session = TestBed.inject(BrowserSessionStore);
  function privateDeliveryResumed()
  {
    assert.isTrue(session.acceptsPrivateFrames());
  }
  await vi.waitFor(privateDeliveryResumed);
  socket?.onopen?.(new Event('open'));
  TestBed.tick();
  const newSummary = { ...summary, limitCents: 3000, leftCents: 2957 };
  receive(newSummary);
  assert.include(root.textContent, '€30.00');

  const staleResponse = Response.json(exampleAccount);
  const parseStaleResponse = vi.spyOn(staleResponse, 'json');
  delayedAccount.release(staleResponse);
  await delayedAccount.promise;
  assert.lengthOf(parseStaleResponse.mock.calls, 0);
  fixture.detectChanges();
  assert.include(root.textContent, 'bailey@example.test');
  assert.include(root.textContent, secondPlan);
  assert.include(root.textContent, '€30.00');
  assert.notInclude(root.textContent, 'alex@example.test');
  assert.notInclude(root.textContent, firstPlan);
  assert.notInclude(root.textContent, '€20.00');
}

it('rebinds the private cards after a tab switch, even if the previous person’s reply arrives late',
  rebindsAfterTabSwitch);
