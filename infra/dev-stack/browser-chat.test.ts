import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Page } from 'playwright';
import { browserChatJourney } from './browser-chat.ts';

function firstReplyFixture() {
  const waiting = Promise.withResolvers<() => void>();

  async function ignore() {}
  function sameLocator() {
    return locator;
  }
  async function isVisible() {
    return false;
  }
  async function profile() {
    return { user: { name: 'Fixture member' } };
  }
  async function response() {
    return { json: profile };
  }
  function viewportSize() {
    return { width: 390, height: 844 };
  }
  function replyObserved() {
    throw new Error('Reply assertion reached');
  }

  async function waitForText(options?: { timeout?: number }) {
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

  const locator = {
    fill: ignore, press: ignore, waitFor: ignore, isVisible,
    or: sameLocator, first: sameLocator,
  };
  const caret = { waitFor: waitForText };
  const reply = { filter: replyObserved };
  function getByRole(role: string) {
    if (role === 'article') return reply;
    return locator;
  }
  function findLocator(selector: string) {
    if (selector === '.caret') return caret;
    return locator;
  }
  const page = {
    bringToFront: ignore, viewportSize, request: { get: response },
    goto: ignore, getByRole, getByText: sameLocator, locator: findLocator,
    waitForFunction: ignore, evaluate: ignore, keyboard: { press: ignore },
  };
  return { page: page as unknown as Page, waiting: waiting.promise };
}

async function acceptsSlowFirstText(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = firstReplyFixture();
  const journey = browserChatJourney(fixture.page, 'https://stack.example.test');
  const completed = assert.rejects(journey, /Reply assertion reached/);
  const publishText = await fixture.waiting;
  context.mock.timers.tick(35_000);
  publishText();
  await completed;
}

async function refusesMissingFirstText(context: TestContext) {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fixture = firstReplyFixture();
  const journey = browserChatJourney(fixture.page, 'https://stack.example.test');
  const refused = assert.rejects(journey, /First chat text deadline/);
  await fixture.waiting;
  context.mock.timers.tick(120_001);
  await refused;
}

void test('lets the first native reply exceed the browser action deadline', acceptsSlowFirstText);
void test('still refuses a first native reply that never supplies text', refusesMissingFirstText);
