import { sharedStateKindSchema } from '@opencrane/protocol-status';
import { fixtureElement } from '../../../../../test/support/fixture-element';
import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { LIVE_VIEWER, LiveViewComponent } from './live-view.component';
import type { RawChannel } from '@novnc/novnc/lib/rfb.js';

function restoreGlobals()
{
  vi.useRealTimers();
  vi.unstubAllGlobals();
}
afterEach(restoreGlobals);

function installDialogMethods(value: Element | null): void
{
  if (!(value instanceof HTMLDialogElement))
    throw new Error('Missing live-view dialog');
  Object.defineProperty(value, 'showModal', { configurable: true, value: vi.fn() });
  Object.defineProperty(value, 'close', { configurable: true, value: vi.fn() });
}

it('keeps the initial disconnected status paused with only its state label', () =>
{
  const fixture = TestBed.createComponent(LiveViewComponent);
  fixture.componentRef.setInput('conversationId', 'chat');
  fixture.detectChanges();
  const element = fixtureElement(fixture);
  const status = element.querySelector('dialog [role="status"]');
  expect(status?.querySelector('[data-state]')?.getAttribute('data-state')).toBe('paused');
  expect(status?.textContent?.trim()).toBe('Disconnected');
  fixture.destroy();
});

it('clears the desktop and explains a refused view without offering control', async () =>
{
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 403 })));
  const fixture = TestBed.createComponent(LiveViewComponent);
  fixture.componentRef.setInput('conversationId', 'chat');
  await fixture.whenStable();
  const element = fixtureElement(fixture);
  // jsdom has no dialog methods; Chromium checks focus and Escape handling.
  installDialogMethods(element.querySelector('dialog'));
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  expect(element.textContent).toContain('Unavailable');
  expect(element.querySelector('[data-state=refused]')).not.toBeNull();
  expect(element.textContent).toContain('Read-only');
  expect(element.querySelector('canvas')).toBeNull();
  expect(element.textContent).not.toMatch(/Take control|Clipboard/u);
});

it('cancels an old conversation view when the session panel switches conversation', async () =>
{
  let finish!: (response: Response) => void;
  function waitForResponse(resolve: (response: Response) => void)
  {
    finish = resolve;
  }
  function pendingRequest()
  {
    return new Promise<Response>(waitForResponse);
  }
  const request = vi.fn(pendingRequest);
  vi.stubGlobal('fetch', request);
  const fixture = TestBed.createComponent(LiveViewComponent);
  fixture.componentRef.setInput('conversationId', 'old');
  await fixture.whenStable();
  const element = fixtureElement(fixture);
  // jsdom has no dialog methods; Chromium checks focus and Escape handling.
  installDialogMethods(element.querySelector('dialog'));
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  expect(element.textContent).toContain('Connecting');
  fixture.componentRef.setInput('conversationId', 'new');
  await fixture.whenStable();
  expect(element.textContent).toContain('Disconnected');
  finish(new Response('{"ticket":"old-ticket","sessionId":"old-session"}'));
  await fixture.whenStable();
  expect(element.textContent).toContain('Watch your computer');
  expect(element.querySelector('canvas')).toBeNull();
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  expect(request).toHaveBeenLastCalledWith('/api/conversations/new/view', expect.objectContaining({ method: 'POST' }));
  finish(new Response('{}', { status: 403 }));
  await fixture.whenStable();
});


class FakeSocket extends EventTarget
{
  static last: FakeSocket;
  binaryType = 'arraybuffer';
  readyState = 0;
  protocol = 'binary';
  send = vi.fn();
  message(data: string | ArrayBuffer)
  {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  constructor(_url: string | URL, _protocols: string[])
  {
    super();
    FakeSocket.last = this;
  }
  close = vi.fn();
}
class FakeRfb extends EventTarget
{
  static instances: FakeRfb[] = [];
  readonly frames: ArrayBuffer[] = [];
  viewOnly = false;
  scaleViewport = false;
  resizeSession = false;
  focusOnClick = false;
  disconnect = vi.fn();
  constructor(target: HTMLElement, socket: RawChannel)
  {
    super();
    FakeRfb.instances.push(this);
    target.append(document.createElement('canvas'));
    const frames = this.frames;
    socket.onmessage = function received(event: MessageEvent<ArrayBuffer>)
    {
      frames.push(event.data);
    };
  }
}
/** Resolve the in-memory display without loading a browser-only module. */
function loadFakeViewer()
{
  return Promise.resolve(FakeRfb);
}
const testAdmission = { ticket: 'test', sessionId: 'test-session' };

/** Open the same dialog the user opens, with a controlled admission reply. */
async function watchFakeView(status: number, body = JSON.stringify(testAdmission))
{
  FakeRfb.instances = [];
  const request = vi.fn<() => Promise<Response>>();
  const response = new Response(body, { status });
  request.mockResolvedValue(response);
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('WebSocket', FakeSocket);
  const provider = { provide: LIVE_VIEWER, useValue: loadFakeViewer };
  TestBed.configureTestingModule({ providers: [provider] });
  const fixture = TestBed.createComponent(LiveViewComponent);
  fixture.componentRef.setInput('conversationId', 'chat');
  await fixture.whenStable();
  const element = fixtureElement(fixture);
  installDialogMethods(element.querySelector('dialog'));
  element.querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  return { fixture, element, request };
}

/** Confirm permission and connect a real channel to the test display. */
function allowViewing(): void
{
  const socket = FakeSocket.last;
  socket.readyState = 1;
  socket.dispatchEvent(new Event('open'));
  socket.message('{"lease":"valid","at":0,"until":1500}');
  for (let index = 0; index < 4; index++)
    socket.message(new ArrayBuffer(1));
  const viewer = FakeRfb.instances[0];
  if (!viewer)
    throw new Error('Expected an admitted display');
  viewer.dispatchEvent(new Event('connect'));
}

/** Check the control itself, independently of any screenshot status text. */
function expectNoScreenshot(element: HTMLElement): void
{
  for (const button of element.querySelectorAll('button'))
    expect(button.textContent?.trim()).not.toBe('Screenshot');
}

/** Check the controls as the connection opens, pauses and loses access. */
async function checkScreenshotVisibility()
{
  const { fixture, element } = await watchFakeView(200);
  expect(element.textContent).toContain('Connecting');
  expectNoScreenshot(element);
  allowViewing();
  FakeSocket.last.message('{"lease":"paused"}');
  fixture.detectChanges();
  expect(element.textContent).toContain('Paused');
  expectNoScreenshot(element);
  const options = { code: 4003 };
  FakeSocket.last.dispatchEvent(new CloseEvent('close', options));
  fixture.detectChanges();
  expect(element.textContent).toContain('Access changed');
  expectNoScreenshot(element);
  fixture.destroy();
}

it('offers Screenshot only while the viewer is Viewing', checkScreenshotVisibility);

async function unconfirmedBrowserAdmission()
{
  const { fixture, element, request } = await watchFakeView(503);
  expect(element.textContent).toContain('Failed');
  expectNoScreenshot(element);
  expect(element.querySelector('oc-shared-state [data-state="failed"]')).not.toBeNull();
  expect(element.textContent).toContain("Access checks didn't answer in time");
  const retry = element.querySelector<HTMLButtonElement>('.retry');
  expect(retry?.textContent).toContain('Try again');
  retry!.click();
  await fixture.whenStable();
  expect(request).toHaveBeenCalledTimes(2);
  expect(element.querySelector('canvas')).toBeNull();
}
it('shows Failed and retries admission when POST returns 503', unconfirmedBrowserAdmission);

async function ignoresOldSocketMessage(message: string)
{
  const { fixture, element, request } = await watchFakeView(200);
  const oldSocket = FakeSocket.last;
  oldSocket.dispatchEvent(new CloseEvent('close'));
  fixture.detectChanges();
  const replacement = new Response('{"ticket":"replacement","sessionId":"next-session"}');
  request.mockResolvedValue(replacement);
  element.querySelector<HTMLButtonElement>('.retry')!.click();
  await fixture.whenStable();
  const replacementSocket = FakeSocket.last;
  expect(replacementSocket).not.toBe(oldSocket);

  replacementSocket.message(JSON.stringify({ lease: 'valid', at: 0, until: 1000 }));
  fixture.detectChanges();
  expect(element.textContent).toContain('Access confirmed.');

  oldSocket.message(message);

  fixture.detectChanges();
  expect(element.textContent).toContain('Access confirmed.');
  expect(element.textContent).toContain('Connecting');
  fixture.destroy();
}

it('ignores an old socket pause notice after opening a replacement viewer', async () =>
{
  await ignoresOldSocketMessage('{"lease":"paused"}');
});

it('ignores an invalid notice from an old socket after opening a replacement viewer', async () =>
{
  await ignoresOldSocketMessage('{"lease":"unsupported"}');
});

async function browserCloseState(scenario: { code: number; state: string })
{
  const { fixture, element } = await watchFakeView(200);
  expect(element.querySelector('canvas')).not.toBeNull();
  const closed = new CloseEvent('close', { code: scenario.code });
  FakeSocket.last.dispatchEvent(closed);
  await fixture.whenStable();
  expect(element.textContent).toContain(scenario.state);
  expect(element.querySelector('canvas')).toBeNull();
}
it.each([
  { code: 4503, state: 'Failed' }, { code: 4003, state: 'Access changed' },
])('clears the canvas and shows $state for close $code', browserCloseState);

it('shows Screenshot only while Viewing and keeps its keyboard action disabled while busy', async () =>
{
  const { fixture, element } = await watchFakeView(200);
  expect(element.querySelector('button')?.textContent).toContain('Watch your computer');
  expect(element.textContent).not.toContain('Screenshot');
  allowViewing();
  fixture.detectChanges();
  const screenshot = element.querySelector<HTMLButtonElement>('.tools button');
  if (!screenshot)
    throw new Error('Missing Screenshot action');
  const requested = vi.fn();
  fixture.componentInstance.captureRequested.subscribe(requested);
  screenshot.focus();
  fixture.componentRef.setInput('captureBusy', true);
  fixture.detectChanges();
  expect(screenshot.getAttribute('aria-disabled')).toBe('true');
  expect(screenshot.disabled).toBe(false);
  expect(document.activeElement).toBe(screenshot);
  screenshot.click();
  expect(requested).not.toHaveBeenCalled();
  fixture.componentRef.setInput('captureBusy', false);
  fixture.detectChanges();
  screenshot.focus();
  screenshot.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  screenshot.click();
  expect(requested).toHaveBeenCalledOnce();
  fixture.destroy();
});

it('keeps the capture status outside Viewing and announces at both component entry points', async () =>
{
  const { fixture, element } = await watchFakeView(200);
  const state = {
    kind: sharedStateKindSchema.enum.unknown, message: 'Screenshot outcome unknown', detail: 'Check status.',
    safeToRetry: false, repeatAvailable: true,
  };
  fixture.componentRef.setInput('capture', state);
  fixture.detectChanges();
  const entry = element.querySelector('.entry-capture-status');
  const dialog = element.querySelector('dialog');
  const sheetStatus = element.querySelector('.capture-status');
  expect(entry?.querySelector('[role="status"]')?.getAttribute('role')).toBe('status');
  expect(dialog?.contains(entry)).toBe(false);
  expect(sheetStatus?.querySelector('oc-shared-state')).not.toBeNull();
  expect(element.textContent).toContain('Send the same request again');
  allowViewing();
  FakeSocket.last.message('{"lease":"paused"}');
  fixture.detectChanges();
  expect(element.querySelector('.capture-status')?.textContent)
    .toContain('Screenshot outcome unknown');
  FakeSocket.last.dispatchEvent(new CloseEvent('close'));
  fixture.detectChanges();
  expect(element.querySelector('.capture-status')?.textContent)
    .toContain('Screenshot outcome unknown');
  const repeated = vi.fn();
  fixture.componentInstance.captureRepeated.subscribe(repeated);
  element.querySelector<HTMLButtonElement>('.repeat-capture')?.click();
  expect(repeated).toHaveBeenCalledOnce();
});

it('wires the unknown action to status refresh and failed safe retry to repeat', async () =>
{
  const { fixture, element } = await watchFakeView(503);
  const checked = vi.fn();
  const repeated = vi.fn();
  fixture.componentInstance.captureStatusChecked.subscribe(checked);
  fixture.componentInstance.captureRepeated.subscribe(repeated);
  fixture.componentRef.setInput('capture', {
    kind: sharedStateKindSchema.enum.unknown, message: 'Screenshot outcome unknown', detail: 'Check status.',
    safeToRetry: false, repeatAvailable: false,
  });
  fixture.detectChanges();
  element.querySelector<HTMLButtonElement>('.entry-capture-status button')?.click();
  expect(checked).toHaveBeenCalledOnce();
  fixture.componentRef.setInput('capture', {
    kind: 'failed', message: "Screenshot wasn't saved", detail: 'Same request.',
    safeToRetry: true, repeatAvailable: false,
  });
  fixture.detectChanges();
  const actions = [...element.querySelectorAll<HTMLButtonElement>('oc-shared-state button')];
  actions.find(button => button.textContent?.includes('Try again'))?.click();
  expect(repeated).toHaveBeenCalledOnce();
});

it('offers Reconnect when disconnected and gives the unavailable screenshot explanation', async () =>
{
  const { fixture, element, request } = await watchFakeView(200);
  FakeSocket.last.dispatchEvent(new CloseEvent('close'));
  fixture.detectChanges();
  expect(element.textContent).toContain('Reconnect to take a screenshot.');
  expect(element.querySelector('.retry')?.textContent).toContain('Reconnect');
  expectNoScreenshot(element);
  const denied = new Response('{}', { status: 403 });
  request.mockResolvedValue(denied);
  element.querySelector<HTMLButtonElement>('.retry')!.click();
  await fixture.whenStable();
  expectNoScreenshot(element);
  expect(element.textContent)
    .toContain('New screenshots are not available until you can watch this computer.');
});

it('hides expired pixels, clears paused pixels and rebuilds the viewer without another POST',
  async function pauseResume()
  {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    FakeRfb.instances = [];
    const { fixture, element, request } = await watchFakeView(200);
    expect(element.textContent).toContain('Connecting');
    expect(element.textContent).toContain('Checking your access…');
    expect(element.querySelector('oc-modal-sheet')).not.toBeNull();
    expect(element.querySelector('oc-shared-state [data-state="checking"]')).not.toBeNull();
    const socket = FakeSocket.last;
    socket.readyState = 1;
    socket.dispatchEvent(new Event('open'));
    socket.message('{"lease":"valid","at":0,"until":1500}');
    await fixture.whenStable();
    expect(element.textContent).toContain('Access confirmed. Starting the desktop…');
    expect(element.textContent).not.toContain('Checking your access to this chat.');
    for (let index = 0; index < 4; index++) socket.message(new ArrayBuffer(1));
    const first = FakeRfb.instances[0]!;
    first.dispatchEvent(new Event('connect'));
    await fixture.whenStable();
    expect(element.textContent).toContain('Viewing');
    expect(element.querySelector('oc-shared-state [data-state="ready"]')).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    await fixture.whenStable();
    expect(element.textContent).toContain('Paused');
    expect(element.querySelector<HTMLElement>('.display')!.hidden).toBe(true);
    expect(element.querySelector('canvas')).not.toBeNull();
    expect(element.textContent).not.toContain('Screenshot');
    socket.message('{"lease":"paused"}');
    await fixture.whenStable();
    expect(first.disconnect).toHaveBeenCalledOnce();
    expect(element.querySelector('canvas')).toBeNull();
    expect(element.textContent).toContain('Paused — checking your access');
    expect(element.querySelector('oc-shared-state [data-state="paused"]')).not.toBeNull();
    socket.message('{"lease":"valid","at":1500,"until":3000}');
    await fixture.whenStable();
    expect(FakeRfb.instances).toHaveLength(2);
    expect(FakeRfb.instances[1]!.frames).toHaveLength(4);
    expect(element.textContent).toContain('Paused');
    FakeRfb.instances[1]!.dispatchEvent(new Event('connect'));
    await fixture.whenStable();
    expect(element.textContent).toContain('Viewing');
    expect(element.querySelector('oc-shared-state [data-state="ready"]')).not.toBeNull();
    expect(request).toHaveBeenCalledOnce();
    fixture.destroy();
  });

/** Reject a partial admission before noVNC or the viewing socket can use its ticket. */
async function refusesPartialAdmission()
{
  const { fixture, element } = await watchFakeView(200, '{"ticket":"missing-session"}');
  expect(FakeRfb.instances).toHaveLength(0);
  expect(element.textContent).toContain('Disconnected');
  expect(element.querySelector('canvas')).toBeNull();
  fixture.destroy();
}

it('rejects a viewing ticket with no session id', refusesPartialAdmission);
