import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { test, type TestContext } from 'node:test';
import { chromium, type Locator } from 'playwright';
import { waitForChatText } from './browser-chat.ts';
import { prepareColleagueWorkspace } from './browser-persona.ts';

function firstReplyFixture() {
  const waiting = Promise.withResolvers<() => void>();

  async function waitForText(options?: Parameters<Locator['waitFor']>[0]) {
    const visible = Promise.withResolvers<void>();
    function expired() {
      visible.reject(new Error('First chat text deadline'));
    }
    const timer = setTimeout(expired, options?.timeout ?? 30_000);
    function publishText() {
      clearTimeout(timer);
      visible.resolve();
    }
    waiting.resolve(publishText);
    await visible.promise;
  }

  const caret = { waitFor: waitForText };
  return { caret, waiting: waiting.promise };
}

async function acceptsSlowFirstText(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = firstReplyFixture();
  const completed = waitForChatText(fixture.caret);
  const publishText = await fixture.waiting;
  context.mock.timers.tick(35_000);
  publishText();
  await completed;
}

async function refusesMissingFirstText(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = firstReplyFixture();
  const pending = waitForChatText(fixture.caret);
  const refused = assert.rejects(pending, /First chat text deadline/);
  await fixture.waiting;
  context.mock.timers.tick(120_001);
  await refused;
}

void test('lets the first native reply exceed the browser action deadline', acceptsSlowFirstText);
void test('still refuses a first native reply that never supplies text', refusesMissingFirstText);

async function serveColleagueWelcome(context: TestContext) {
  const calls: string[] = [];
  const entry = { status: 200, next: 'survey', saveSkip: true };
  const survey = '<form method="post" action="/api/onboarding/survey">'
    + '<button name="operation" value="skip">Skip welcome setup</button></form>';

  function respond(request: IncomingMessage, response: ServerResponse) {
    request.resume();
    switch (`${request.method} ${request.url}`) {
      case 'GET /api/onboarding/entry':
        calls.push('read entry');
        response.writeHead(entry.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ next: entry.next }));
        break;
      case 'GET /welcome/survey':
        calls.push('open survey');
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end(survey);
        break;
      case 'POST /api/onboarding/survey':
        calls.push('submit skip');
        if (entry.saveSkip) {
          entry.next = 'workspace';
        }
        response.writeHead(303, { location: '/workspace' });
        response.end();
        break;
      case 'GET /workspace':
        calls.push('open workspace');
        response.end('Workspace');
        break;
      default:
        response.writeHead(404);
        response.end();
    }
  }

  const server = createServer(respond);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => server[Symbol.asyncDispose]());
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { origin: `http://127.0.0.1:${address.port}`, calls, entry };
}

async function checksColleagueWelcome(context: TestContext) {
  const { origin, calls, entry } = await serveColleagueWelcome(context);
  const browser = await chromium.launch({ headless: true });
  context.after(() => browser.close());
  const page = await browser.newPage();
  const skipRequests = ['read entry', 'open survey', 'submit skip', 'open workspace', 'read entry'];

  await prepareColleagueWorkspace(page, origin);
  assert.deepEqual(calls, skipRequests);
  assert.equal(page.url(), `${origin}/workspace`);

  calls.length = 0;
  await prepareColleagueWorkspace(page, origin);
  assert.deepEqual(calls, ['read entry']);

  calls.length = 0;
  entry.next = 'persona';
  await assert.rejects(prepareColleagueWorkspace(page, origin), /colleague must need the survey/u);
  entry.status = 503;
  await assert.rejects(prepareColleagueWorkspace(page, origin), /entry must be readable/u);
  assert.deepEqual(calls, ['read entry', 'read entry']);

  calls.length = 0;
  entry.status = 200;
  entry.next = 'survey';
  entry.saveSkip = false;
  await assert.rejects(prepareColleagueWorkspace(page, origin), /saved workspace access/u);
  assert.deepEqual(calls, skipRequests);
}

void test('skips welcome once in the browser and requires saved workspace access',
  checksColleagueWelcome);
