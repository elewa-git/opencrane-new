import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import { checkBlockedFirstChat, checkReplyAfterReload, sendFirstReply, unlockWithoutAutoSend }
  from './first-reply-journey.ts';

/** What the fixture workspace does, including the broken variants the checks must catch. */
type Fixture = {
  providerReady: boolean;
  sent: boolean;
  providerCalls: number;
  autoSend: boolean;
  dropReply: boolean;
  showAttachWhileBlocked: boolean;
};

/** Start every test with no provider, no message and no broken behaviour. */
function freshFixture(): Fixture {
  return { providerReady: false, sent: false, providerCalls: 0, autoSend: false,
    dropReply: false, showAttachWhileBlocked: false };
}

const setupNotice = `<section aria-label="Personal chat setup">
  <h2>Personal chat needs a model</h2>
  <p>Ask your admin to choose a model and switch on member chats.</p>
  <button type="button" id="check-again">Check again</button>
  <a href="/workspace/direct">Message a colleague</a>
</section>`;
const reply = `<article aria-label="Agent reply"><div class="prose">Hello from your computer.</div>
  <p class="turn-status">Done</p></article>`;

/** Render the composer: blocked with a reason, or ready with the Attach button. */
function composer(fixture: Fixture) {
  const blocked = !fixture.providerReady;
  const attach = !blocked || fixture.showAttachWhileBlocked
    ? '<button type="button" id="attach" aria-label="Attach">+</button>' : '';
  const reason = blocked ? '<div id="composer-reason">Personal chat needs attention.</div>' : '';
  const disabled = blocked ? ' disabled aria-describedby="composer-reason"' : '';
  return `<form class="composer">${reason}<label for="message">Message your agent</label>
    <textarea id="message"${disabled}></textarea>${attach}</form>`;
}

/** The page script: Check again, sending on Enter, and the optional broken auto-send. */
function pageScript(fixture: Fixture) {
  return `<script>
    async function send(text) {
      await fetch('/api/conversations/one/messages', { method: 'POST', body: text });
      document.querySelector('.transcript').innerHTML = ${JSON.stringify(reply)};
    }
    async function checkAgain() {
      const context = await (await fetch('/api/chat')).json();
      if (!context.ready) return;
      ${fixture.autoSend ? "sessionStorage.setItem('autosend', 'yes');" : ''}
      location.reload();
    }
    document.getElementById('check-again')?.addEventListener('click', checkAgain);
    document.getElementById('message').addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); send(event.target.value); }
    });
    if (sessionStorage.getItem('autosend')) {
      sessionStorage.removeItem('autosend');
      send('draft sent without asking');
    }
  </script>`;
}

/** Render the fixture workspace the same way the real page arranges these parts. */
function workspace(fixture: Fixture) {
  const notice = fixture.providerReady ? '' : setupNotice;
  const transcript = fixture.sent && !fixture.dropReply ? reply : '';
  return `<main>${notice}<section class="transcript">${transcript}</section>
    ${composer(fixture)}</main>${pageScript(fixture)}`;
}

/** Serve the fixture workspace, its chat check and its message endpoint. */
function serveFixture(fixture: Fixture) {
  return function serve(request: IncomingMessage, response: ServerResponse): void {
    if (request.url === '/api/chat') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ready: fixture.providerReady }));
      return;
    }
    if (request.url === '/api/conversations/one/messages' && request.method === 'POST') {
      fixture.providerCalls++;
      fixture.sent = true;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(workspace(fixture));
  };
}

/** Open the fixture workspace in a fresh browser page and clean everything up afterwards. */
async function withWorkspace(fixture: Fixture, run: (page: Page) => Promise<void>) {
  const server = createServer(serveFixture(fixture));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/workspace`);
    await run(page);
  } finally {
    await browser?.close();
    server.close();
    await once(server, 'close');
  }
}

/** Read the fixture's provider call count, as the live journey reads the free provider's. */
function counter(fixture: Fixture) {
  return function readRequestCount() {
    return Promise.resolve(fixture.providerCalls);
  };
}

async function blockedMemberSeesWayForward(): Promise<void> {
  const fixture = freshFixture();
  await withWorkspace(fixture, async function check(page) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await checkBlockedFirstChat(page);
    }
  });
  const broken = freshFixture();
  broken.showAttachWhileBlocked = true;
  await withWorkspace(broken, async function check(page) {
    await assert.rejects(checkBlockedFirstChat(page), /Uploading is blocked/u);
  });
}
test('a member without a provider sees a way forward and cannot send or upload',
  blockedMemberSeesWayForward);

async function checkAgainDoesNotSend(): Promise<void> {
  const fixture = freshFixture();
  await withWorkspace(fixture, async function check(page) {
    fixture.providerReady = true;
    const unlocked = await unlockWithoutAutoSend(page, counter(fixture), 500);
    assert.deepEqual(unlocked, { before: 0, recheck: 'check again' });
    assert.equal(fixture.providerCalls, 0);
  });
  const live = freshFixture();
  live.providerReady = true;
  await withWorkspace(live, async function check(page) {
    const unlocked = await unlockWithoutAutoSend(page, counter(live), 500);
    assert.deepEqual(unlocked, { before: 0, recheck: 'live update' });
    assert.equal(live.providerCalls, 0);
  });
  const broken = freshFixture();
  broken.autoSend = true;
  await withWorkspace(broken, async function check(page) {
    broken.providerReady = true;
    const unlocking = unlockWithoutAutoSend(page, counter(broken), 1000);
    await assert.rejects(unlocking, /without being asked/u);
  });
}
test('Check again unlocks chat without sending anything by itself', checkAgainDoesNotSend);

async function replySurvivesReload(): Promise<void> {
  const fixture = freshFixture();
  fixture.providerReady = true;
  await withWorkspace(fixture, async function check(page) {
    await sendFirstReply(page, 5000);
    assert.equal(fixture.providerCalls, 1);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await checkReplyAfterReload(page, 5000);
    }
    assert.equal(fixture.providerCalls, 1);
  });
  const broken = freshFixture();
  broken.providerReady = true;
  broken.dropReply = true;
  await withWorkspace(broken, async function check(page) {
    await sendFirstReply(page, 5000);
    await assert.rejects(checkReplyAfterReload(page, 1000));
  });
}
test('one send gets a reply that is still shown after a reload at both widths',
  replySurvivesReload);
