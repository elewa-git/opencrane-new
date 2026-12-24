import { rfbHandshake, viewerAdmission } from './rfb-fixture.mjs';

function exposeFixtureSocketMethods() {
  const prototype = globalThis.WebSocket.prototype;
  const inherited = Object.getPrototypeOf(prototype);
  const properties = ['send', 'close', 'binaryType', 'onerror', 'onmessage', 'onopen'];
  // Playwright adds a subclass, but noVNC checks only its immediate prototype.
  for (const property of properties) {
    if (Object.hasOwn(prototype, property)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(inherited, property);
    if (descriptor) Object.defineProperty(prototype, property, descriptor);
  }
}

/** Let browser checks control when the desktop connects and when permission ends. */
export async function computerFixture(page, options = {})
{
  const leaseUntilMs = options.leaseUntilMs ?? 1500;
  const { version, replies } = rfbHandshake(1024, 768);
  await page.evaluate(exposeFixtureSocketMethods);
  let resolveClosed;
  const closed = new Promise(resolve => { resolveClosed = resolve; });
  let activeSocket;
  let leaseTimer;
  let release;
  function holdAdmission(resolve) { release = resolve; }
  const admission = new Promise(holdAdmission);
  /** Start the simulated desktop only when the browser check releases admission. */
  async function admitView(route)
  {
    await admission;
    const reply = { json: viewerAdmission };
    await route.fulfill(reply);
  }
  function attachViewer(socket) {
    activeSocket = socket;
    const now = Date.now();
    const leaseLength = Math.min(leaseUntilMs, 1500);
    const accessNotice = JSON.stringify({ lease: 'valid', at: now, until: now + leaseLength });
    socket.send(accessNotice);
    if (leaseUntilMs > 1500) {
      leaseTimer = setInterval(renewLease, 1000);
      leaseTimer.unref();
    }
    let step = 0;
    function handshake() {
      const reply = replies[step];
      if (!reply) return;
      socket.send(reply);
      step++;
    }
    function disconnected() {
      clearInterval(leaseTimer);
      resolveClosed();
    }
    socket.onMessage(handshake);
    socket.onClose(disconnected);
  }
  function renewLease() {
    const at = Date.now();
    const until = at + 1500;
    activeSocket.send(JSON.stringify({ lease: 'valid', at, until }));
  }
  async function start() {
    const canvas = page.locator('oc-live-view .display canvas');
    await canvas.waitFor({ state: 'attached' });
    activeSocket.send(version);
  }
  function revoke() { activeSocket.close({ code: 4003, reason: 'Access changed' }); }
  function disconnect() { activeSocket.close({ code: 1001, reason: 'Fixture disconnected' }); }
  await page.route('**/api/conversations/*/view', admitView);
  await page.routeWebSocket('**/ws/conversations/*/view', attachViewer);
  return { closed, disconnect, revoke, release, start };
}
