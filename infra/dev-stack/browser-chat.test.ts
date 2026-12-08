import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Locator } from 'playwright';
import { waitForChatText } from './browser-chat.ts';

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
