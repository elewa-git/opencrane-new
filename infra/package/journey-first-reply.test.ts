import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';
import * as journey from './first-reply-journey.ts';

type BrokenTranscript = 'missing prompt' | 'duplicate prompt' | 'missing reply' | 'duplicate reply';

type Fixture = {
  providerReady: boolean;
  providerCalls: number;
  colleagueHref: string;
  blockedControl?: 'attach' | 'send' | 'upload';
  autoSend?: boolean;
  duplicatePost?: 'send' | 'reload';
  switchConversation?: boolean;
  initialTranscript?: BrokenTranscript;
  reloadedTranscript?: BrokenTranscript;
};

function freshFixture(): Fixture {
  return { providerReady: false, providerCalls: 0, colleagueHref: '/workspace/direct' };
}

const prompt = '<article aria-label="Your message"><div class="prose">Say hello briefly.</div></article>';
const reply = `<article aria-label="Agent reply"><div class="prose">Hello from your computer.</div>
  <p class="turn-status" role="status">Done</p></article>`;
const composer = `<form class="composer"><label for="message">Message your agent</label>
  <textarea id="message"></textarea><input hidden type="file" aria-label="Choose files">
  <button type="button" aria-label="Attach">+</button>
  <button type="submit" aria-label="Send message">Send</button></form>`;
const startWelcome = '<button type="button">Continue with your assistant</button>';

function setupNotice(fixture: Fixture) {
  return `<section aria-label="Personal chat setup">
    <h2>Personal chat needs a model</h2>
    <p>Ask your admin to choose a model and switch on member chats.</p>
    <button type="button" id="check-again">Check again</button>
    <a href="${fixture.colleagueHref}">Message a colleague</a>
  </section>`;
}

function blockedControl(fixture: Fixture) {
  switch (fixture.blockedControl) {
    case 'attach': return '<button type="button" aria-label="Attach">+</button>';
    case 'send': return '<button type="button" aria-label="Send message">Send</button>';
    case 'upload': return '<input hidden type="file" aria-label="Choose files">';
    default: return '';
  }
}

function transcriptMarkup(broken: BrokenTranscript | undefined) {
  if (broken === 'missing prompt') return reply;
  if (broken === 'duplicate prompt') return prompt + prompt + reply;
  if (broken === 'missing reply') return prompt;
  if (broken === 'duplicate reply') return prompt + reply + reply;
  return prompt + reply;
}

function pageScript(fixture: Fixture, reopened: boolean) {
  return `<script>
    function post(text) {
      return fetch('/api/conversations/one/messages', { method: 'POST', body: text });
    }
    async function send(text) {
      await post(text);
      ${fixture.duplicatePost === 'send' ? 'await post(text);' : ''}
      history.replaceState({}, '', '/workspace?conversation=one');
      document.querySelector('.transcript').innerHTML =
        ${JSON.stringify(transcriptMarkup(fixture.initialTranscript))};
    }
    async function checkAgain() {
      const response = await fetch('/api/chat');
      const context = await response.json();
      if (!context.ready) return;
      ${fixture.autoSend ? "await post('draft sent without asking');" : ''}
      document.getElementById('chat-controls').innerHTML = ${JSON.stringify(startWelcome)};
    }
    function sendOnEnter(event) {
      if (event.target.id === 'message' && event.key === 'Enter') {
        event.preventDefault();
        send(event.target.value);
      }
    }
    const recheckButton = document.getElementById('check-again');
    recheckButton?.addEventListener('click', checkAgain);
    document.addEventListener('keydown', sendOnEnter);
    ${reopened && fixture.switchConversation
      ? "history.replaceState({}, '', '/workspace?conversation=two');" : ''}
    ${reopened && fixture.duplicatePost === 'reload' ? "post('Say hello briefly.');" : ''}
  </script>`;
}

function workspace(fixture: Fixture, reopened: boolean) {
  const controls = fixture.providerReady ? composer : setupNotice(fixture) + blockedControl(fixture);
  const transcript = reopened ? transcriptMarkup(fixture.reloadedTranscript) : '';
  return `<main><section class="transcript">${transcript}</section>
    <div id="chat-controls">${controls}</div></main>${pageScript(fixture, reopened)}`;
}

function serveFixture(fixture: Fixture) {
  return function serve(request: IncomingMessage, response: ServerResponse): void {
    if (request.url === '/api/chat') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ready: fixture.providerReady }));
      return;
    }
    if (request.url === '/api/conversations/one/messages' && request.method === 'POST') {
      fixture.providerCalls++;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
      return;
    }
    const reopened = request.url === '/workspace?conversation=one' && fixture.providerCalls > 0;
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(workspace(fixture, reopened));
  };
}

async function withWorkspace(fixture: Fixture, run: (page: Page, fixture: Fixture) => Promise<void>) {
  const serve = serveFixture(fixture);
  const server = createServer(serve);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/workspace`);
    await run(page, fixture);
  } finally {
    await browser?.close();
    server.close();
    await once(server, 'close');
  }
}

function counter(fixture: Fixture) {
  return function readRequestCount() {
    return Promise.resolve(fixture.providerCalls);
  };
}

async function checkBlockedAtBothWidths(page: Page) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await journey.checkBlockedFirstChat(page);
  }
}

async function blockedMemberSeesWayForward() {
  await withWorkspace(freshFixture(), checkBlockedAtBothWidths);
}

test('a blocked member sees a colleague link and cannot send or upload at either width',
  blockedMemberSeesWayForward);

async function checkBlockedControlIsRejected(page: Page, fixture: Fixture) {
  let error = /Uploading is blocked/u;
  if (fixture.blockedControl === 'send') error = /Sending is blocked/u;
  if (!fixture.blockedControl) error = /opens colleague messaging/u;
  await assert.rejects(journey.checkBlockedFirstChat(page), error);
}

async function blockedControlsAreRejected() {
  const badLink = freshFixture();
  badLink.colleagueHref = '/org/models';
  await withWorkspace(badLink, checkBlockedControlIsRejected);
  const controls = ['send', 'attach', 'upload'] as const;
  for (const control of controls) {
    const fixture = freshFixture();
    fixture.blockedControl = control;
    await withWorkspace(fixture, checkBlockedControlIsRejected);
  }
}

test('a broken colleague link or a blocked chat with send or upload controls cannot pass',
  blockedControlsAreRejected);

async function checkPrematureWelcomeControls(page: Page, fixture: Fixture) {
  const blockedMarkup = setupNotice(fixture);
  const prematureControls = [
    '<nav aria-label="Sessions"><a href="/welcome"># welcome</a></nav>',
    '<button aria-label="Open navigation">☰</button>',
    '<section aria-label="Saved welcome conversation">Your assistant</section>',
    '<section aria-label="Conversation messages">Your assistant</section>',
    '<p>What would make this week easier?</p>',
    startWelcome,
    '<button>Continue without an assistant</button>',
    '<label>Your answer<textarea></textarea></label>',
    '<button>Send answer</button>',
    '<a href="/workspace">Start a new chat</a>',
    composer,
  ];
  for (const controls of prematureControls) {
    await page.setContent(blockedMarkup + controls);
    await assert.rejects(journey.checkBlockedFirstChat(page), /blocked without a model/u);
  }
}

async function prematureWelcomeControlsAreRejected() {
  await withWorkspace(freshFixture(), checkPrematureWelcomeControls);
}

test('blocked chat refuses an early transcript, session navigation or welcome controls',
  prematureWelcomeControlsAreRejected);

async function checkQuietUnlock(page: Page, fixture: Fixture) {
  const posts = journey.watchMessagePosts(page);
  const readRequestCount = counter(fixture);
  try {
    fixture.providerReady = true;
    const unlocked = await journey.unlockWithoutAutoSend(page, readRequestCount, posts);
    assert.equal(unlocked, 0);
    const assistant = page.getByRole('button', { name: 'Continue with your assistant' });
    assert.equal(await assistant.isEnabled(), true);
  } finally {
    posts.stop();
  }
}

async function chatCanUnlockQuietly() {
  await withWorkspace(freshFixture(), checkQuietUnlock);
}

test('Check again makes the next welcome step available without sending anything',
  chatCanUnlockQuietly);

async function postBeforeConnection() {
  await fetch('/api/conversations/one/messages', { method: 'POST', body: 'early draft' });
}

async function checkAutomaticSendIsRejected(page: Page, fixture: Fixture) {
  const posts = journey.watchMessagePosts(page);
  const readRequestCount = counter(fixture);
  try {
    if (!fixture.autoSend) await page.evaluate(postBeforeConnection);
    fixture.providerReady = true;
    const unlocking = journey.unlockWithoutAutoSend(page, readRequestCount, posts);
    await assert.rejects(unlocking, /without being asked/u);
  } finally {
    posts.stop();
  }
}

async function automaticSendsAreRejected() {
  for (const autoSend of [false, true]) {
    const fixture = freshFixture();
    fixture.autoSend = autoSend;
    await withWorkspace(fixture, checkAutomaticSendIsRejected);
  }
}

test('a message posted before or during Check again cannot pass', automaticSendsAreRejected);

async function checkPromptAndReplyAtBothWidths(page: Page, fixture: Fixture) {
  const posts = journey.watchMessagePosts(page);
  try {
    const conversation = await journey.sendFirstReply(page, 5000);
    assert.equal(conversation, 'one');
    posts.assertSingle(conversation);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await journey.checkReplyAfterReload(page, 5000, conversation);
      posts.assertSingle(conversation);
    }
    assert.equal(fixture.providerCalls, 1);
  } finally {
    posts.stop();
  }
}

async function promptAndReplySurviveReload() {
  const fixture = freshFixture();
  fixture.providerReady = true;
  await withWorkspace(fixture, checkPromptAndReplyAtBothWidths);
}

test('one send is shown with its reply after reload at both widths', promptAndReplySurviveReload);

async function checkBadTranscriptBeforeReload(error: RegExp, page: Page) {
  await assert.rejects(journey.sendFirstReply(page, 1000), error);
}

async function checkBadTranscriptAfterReload(error: RegExp, page: Page) {
  await journey.sendFirstReply(page, 5000);
  await assert.rejects(journey.checkReplyAfterReload(page, 1000, 'one'), error);
}

async function incompleteOrDuplicateTranscriptsAreRejected() {
  const counts: [BrokenTranscript, RegExp][] = [
    ['missing prompt', /Exactly one prompt/u],
    ['duplicate prompt', /Exactly one prompt/u],
    ['duplicate reply', /Exactly one agent reply/u],
  ];
  for (const [broken, error] of counts) {
    const before = freshFixture();
    before.providerReady = true;
    before.initialTranscript = broken;
    const checkBefore = checkBadTranscriptBeforeReload.bind(undefined, error);
    await withWorkspace(before, checkBefore);
    const after = freshFixture();
    after.providerReady = true;
    after.reloadedTranscript = broken;
    const checkAfter = checkBadTranscriptAfterReload.bind(undefined, error);
    await withWorkspace(after, checkAfter);
  }
}

test('wrong transcript counts fail before and after reload',
  incompleteOrDuplicateTranscriptsAreRejected);

async function checkReloadWithoutReply(page: Page) {
  await journey.sendFirstReply(page, 5000);
  await assert.rejects(journey.checkReplyAfterReload(page, 1000, 'one'));
}

async function invalidReloadIsRejected() {
  const missing = freshFixture();
  missing.providerReady = true;
  missing.reloadedTranscript = 'missing reply';
  await withWorkspace(missing, checkReloadWithoutReply);
  const switched = freshFixture();
  switched.providerReady = true;
  switched.switchConversation = true;
  const checkSwitch = checkBadTranscriptAfterReload.bind(undefined, /same conversation/u);
  await withWorkspace(switched, checkSwitch);
}

test('a missing reply or a switch to another conversation after reload cannot pass',
  invalidReloadIsRejected);

async function checkDuplicatePostIsRejected(page: Page, fixture: Fixture) {
  const posts = journey.watchMessagePosts(page);
  try {
    const conversation = await journey.sendFirstReply(page, 5000);
    if (fixture.duplicatePost === 'reload') {
      posts.assertSingle(conversation);
      await journey.checkReplyAfterReload(page, 5000, conversation);
    }
    const checkSinglePost = posts.assertSingle.bind(undefined, conversation);
    assert.throws(checkSinglePost, /Exactly one message POST/u);
  } finally {
    posts.stop();
  }
}

async function duplicatePostsAreRejected() {
  for (const stage of ['send', 'reload'] as const) {
    const fixture = freshFixture();
    fixture.providerReady = true;
    fixture.duplicatePost = stage;
    await withWorkspace(fixture, checkDuplicatePostIsRejected);
  }
}

test('a duplicate message POST during send or reload cannot pass with one visible reply',
  duplicatePostsAreRejected);

async function checkTeamOnlyNotice(page: Page) {
  const explanation = 'You don’t have a personal assistant. You can ask your admin about adding one.';
  const notice = `<section aria-label="Personal chat setup">
    <h2>Your workspace is set up for team conversations</h2>
    <p>${explanation}</p>
    <a href="/workspace/direct">Message a colleague</a>
  </section>`;
  await page.setContent(notice);
  await journey.checkUnassignedChat(page);
  await page.setContent(notice.replace(explanation, 'Your model is offline.'));
  await assert.rejects(journey.checkUnassignedChat(page), /no personal assistant/u);
  await page.setContent(notice.replace('/workspace/direct', '/workspace'));
  await assert.rejects(journey.checkUnassignedChat(page), /opens colleague messaging/u);
}

async function unassignedMemberSeesColleagueLink() {
  await withWorkspace(freshFixture(), checkTeamOnlyNotice);
}

test('a member invited without an assistant gets an explanation and a working colleague link',
  unassignedMemberSeesColleagueLink);
