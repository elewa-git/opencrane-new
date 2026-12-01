import { TestBed } from '@angular/core/testing';
import { AccountScreen } from './account-screen';
import { SOCKET_FACTORY, type SocketLike } from '../core/socket-factory';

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
  let body: unknown = { state: 'complete' };
  if (input === '/auth/me') body = { authenticated: true, user: { name: 'Alex' } };
  return Promise.resolve(new Response(JSON.stringify(body)));
}

function receive(budget: unknown): void {
  const message = { type: 'context', topic: 'chat-context',
    data: { memberId: 'alice', assistantId: 'personal-alice' }, budget };
  socket?.onmessage?.(new MessageEvent('message', { data: JSON.stringify(message) }));
  TestBed.tick();
}

async function mount() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(reply);
  TestBed.configureTestingModule({ imports: [AccountScreen], providers: [socketProvider] });
  const fixture = TestBed.createComponent(AccountScreen);
  fixture.detectChanges();
  function opened(): void {
    fixture.detectChanges();
    expect(socket).toBeDefined();
  }
  await vi.waitFor(opened);
  socket?.onopen?.(new Event('open'));
  TestBed.tick();
  const root: unknown = fixture.nativeElement;
  if (!(root instanceof HTMLElement)) throw new Error('Missing Account page');
  return { fixture, root };
}

function cleanup(): void {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  socket = undefined;
}
afterEach(cleanup);

async function showsLiveBudget(): Promise<void> {
  const { fixture, root } = await mount();
  expect(sent).toHaveBeenCalledWith(JSON.stringify({
    type: 'subscribe', topic: 'chat-context', budget: true,
  }));
  receive(summary);
  fixture.detectChanges();
  expect(root.textContent).toContain('Monthly budget');
  expect(root.textContent).toContain('€20.00');
  expect(root.textContent).toContain('€0.43');
  expect(root.textContent).toContain('€19.57');
  expect(root.textContent).toContain('gpt-6.1-sol');
  expect(root.textContent).toContain('€0.40');
  expect(root.textContent).toContain('gpt-6-luna');
  expect(root.textContent).toContain('€0.03');
  expect(root.textContent).toContain('1 January 2027');
  expect(root.textContent).toContain('Approximate');
  receive({ ...summary, usedCents: 50, leftCents: 1950 });
  fixture.detectChanges();
  expect(root.textContent).toContain('€0.50');
  expect(root.textContent).toContain('€19.50');
  expect(root.textContent).not.toContain('€0.43');
}
it('shows one monthly budget card and updates amounts without reloading Account', showsLiveBudget);

async function clearsRefusedBudget(): Promise<void> {
  const { fixture, root } = await mount();
  receive({ ...summary, limitCents: null, leftCents: null, usedCents: 0, models: [] });
  fixture.detectChanges();
  expect(root.textContent).toContain('No limit set');
  expect(root.textContent).toContain('Ask an owner');
  receive(summary);
  fixture.detectChanges();
  socket?.onclose?.(new CloseEvent('close', { code: 1008 }));
  fixture.detectChanges();
  expect(root.textContent).not.toContain('€20.00');
  expect(root.textContent).not.toContain('gpt-6.1-sol');
  receive(summary);
  fixture.detectChanges();
  expect(root.textContent).not.toContain('€20.00');
}
it('shows no assigned limit clearly and clears amounts when access is refused', clearsRefusedBudget);
