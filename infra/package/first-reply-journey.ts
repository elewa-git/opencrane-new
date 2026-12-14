import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page, Request } from 'playwright';

/** The prompt the member sends once, and the free test provider's fixed answer to it. */
export const firstReplyPrompt = 'Say hello briefly.';
export const fixtureReplyText = 'Hello from your computer.';

/** Reads how many calls the free test provider has received so far. */
export type RequestCounter = () => Promise<number>;

const messagePath = /^\/api\/conversations\/[^/]+\/messages$/u;
const reloadMarker = '__firstReplyBeforeReload';

/** Find the notice the workspace shows when personal chat cannot start yet. */
function setupNotice(page: Page) {
  return page.getByRole('region', { name: 'Personal chat setup' });
}

/** Find the member's message box by its label. */
function composer(page: Page) {
  return page.getByRole('textbox', { name: 'Message your agent' });
}

/** Find finished agent replies, so a reply still being written is never counted. */
function finishedReplies(page: Page) {
  const replies = page.getByRole('article', { name: 'Agent reply', exact: true });
  return replies.filter({ hasText: 'Done' });
}

/**
 * Check that a member whose organisation has no model provider sees a way forward and can
 * neither send nor upload. The member must be on the workspace with the notice showing.
 */
export async function checkBlockedFirstChat(page: Page): Promise<void> {
  const notice = setupNotice(page);
  await notice.waitFor();
  const heading = notice.getByRole('heading', { name: 'Personal chat needs a model' });
  assert.equal(await heading.isVisible(), true, 'The notice names the missing model');
  const advice = notice.getByText('Ask your admin to choose a model and switch on member chats.');
  assert.equal(await advice.isVisible(), true, 'A member is told who can fix it');
  const adminLink = notice.getByRole('link', { name: 'Review chat setup' });
  assert.equal(await adminLink.count(), 0, 'A member is not sent to admin settings');
  const checkAgain = notice.getByRole('button', { name: 'Check again' });
  assert.equal(await checkAgain.isEnabled(), true, 'The member can check again later');
  const colleague = notice.getByRole('link', { name: 'Message a colleague' });
  assert.equal(await colleague.isVisible(), true, 'The member can still message a colleague');
  assert.equal(await composer(page).isDisabled(), true, 'Sending is blocked without a model');
  const attach = page.getByRole('button', { name: 'Attach' });
  assert.equal(await attach.count(), 0, 'Uploading is blocked without a model');
}

/** Record every message the page posts from now on, so a hidden send cannot go unnoticed. */
function watchMessagePosts(page: Page) {
  const posts: string[] = [];
  /** Keep only message sends; other requests such as the chat check are expected. */
  function record(request: Request) {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && messagePath.test(path)) posts.push(path);
  }
  page.on('request', record);
  /** Stop recording once the check is finished. */
  function stop() {
    page.off('request', record);
  }
  return { posts, stop };
}

/** How chat was unlocked: by pressing Check again, or by a live update before the press. */
export type Recheck = 'check again' | 'live update';

/** Press Check again if the notice is still showing; a live update may already have cleared it. */
async function recheckSetup(page: Page): Promise<Recheck> {
  const notice = setupNotice(page);
  if (!(await notice.isVisible())) return 'live update';
  await notice.getByRole('button', { name: 'Check again' }).click();
  return 'check again';
}

/**
 * Recheck after an admin enabled a model, and prove chat unlocks without sending anything by
 * itself. Waits `settleMs` after unlocking for any late automatic send. Returns the provider
 * call count before the check, for the single send that follows, and how chat was unlocked.
 */
export async function unlockWithoutAutoSend(page: Page, readRequestCount: RequestCounter,
  settleMs: number): Promise<{ before: number; recheck: Recheck }> {
  const before = await readRequestCount();
  const watcher = watchMessagePosts(page);
  let recheck: Recheck;
  try {
    recheck = await recheckSetup(page);
    await setupNotice(page).waitFor({ state: 'hidden' });
    await composer(page).waitFor();
    assert.equal(await composer(page).isEnabled(), true, 'Check again unlocks sending');
    await delay(settleMs);
    assert.equal(watcher.posts.length, 0, 'No message was sent without being asked');
  } finally {
    watcher.stop();
  }
  assert.equal(await readRequestCount(), before, 'The provider got no call without being asked');
  assert.equal(await finishedReplies(page).count(), 0, 'No reply appeared without being asked');
  return { before, recheck };
}

/** Send the first prompt once and wait up to `waitMs` for the finished fixture reply. */
export async function sendFirstReply(page: Page, waitMs: number): Promise<void> {
  const box = composer(page);
  await box.fill(firstReplyPrompt);
  await box.press('Enter');
  const reply = finishedReplies(page);
  await reply.first().waitFor({ timeout: waitMs });
  const content = reply.first().locator('.prose');
  assert.equal(await content.innerText(), fixtureReplyText, 'The reply is the fixture answer');
}

/** Mark the current page so a reload that kept the old page in memory is caught. */
async function markPage(page: Page) {
  await page.evaluate(`window.${reloadMarker} = true`);
}

/** Check the mark is gone, which shows the page was really loaded again. */
async function pageWasReloaded(page: Page) {
  return (await page.evaluate(`window.${reloadMarker} === undefined`)) === true;
}

/**
 * Reload the conversation and check the one reply is still there, read again from the
 * server rather than left over from the old page. Waits up to `waitMs` for the reply.
 */
export async function checkReplyAfterReload(page: Page, waitMs: number): Promise<void> {
  await markPage(page);
  await page.reload();
  assert.equal(await pageWasReloaded(page), true, 'The page was loaded again');
  const reply = finishedReplies(page);
  await reply.first().waitFor({ timeout: waitMs });
  assert.equal(await reply.count(), 1, 'Exactly one reply is shown after reload');
  const content = reply.first().locator('.prose');
  assert.equal(await content.innerText(), fixtureReplyText, 'The same reply is shown');
  assert.equal(await reply.first().isVisible(), true, 'The reply is visible at this width');
}
