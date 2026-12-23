import assert from 'node:assert/strict';
import { test } from 'node:test';
import { disposeJourneyBrowser } from './journey-browser.ts';

async function keepsOriginalFailure() {
  const original = new Error('Original journey step failed');
  const logout = new Error('Logout check failed');
  let browserClosed = false;
  function closeBrowser() {
    browserClosed = true;
    return Promise.resolve();
  }
  function checkLogout() {
    return Promise.reject(logout);
  }
  const session = { browser: { close: closeBrowser }, close: checkLogout };
  async function runJourney() {
    try {
      throw original;
    } finally {
      await disposeJourneyBrowser(session);
    }
  }
  function isOriginal(error: unknown) {
    return error === original;
  }
  await assert.rejects(runJourney, isOriginal);
  assert.equal(browserClosed, true);
}

async function acceptsNoBrowser() {
  await disposeJourneyBrowser(undefined);
}

void test('closes the browser without replacing the original journey failure', keepsOriginalFailure);
void test('cleans up when no browser was started', acceptsNoBrowser);
