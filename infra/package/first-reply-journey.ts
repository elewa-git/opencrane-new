import assert from 'node:assert/strict';
import type { Page, Request } from 'playwright';

/** The prompt the member sends once, and the free test provider's fixed answer to it. */
const firstReplyPrompt = 'Say hello briefly.';
const fixtureReplyText = 'Hello from your computer.';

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
  return page.getByRole('textbox', { name: 'Message your agent', exact: true });
}

/** Find all agent replies so an extra unfinished reply also fails the journey. */
function agentReplies(page: Page) {
  return page.getByRole('article', { name: 'Agent reply', exact: true });
}

/** Check the link in the setup notice, independently of links in the navigation menu. */
async function colleagueLink(page: Page) {
  const notice = setupNotice(page);
  const colleague = notice.getByRole('link', { name: 'Message a colleague' });
  assert.equal(await colleague.isVisible(), true, 'The member can still message a colleague');
  const colleagueHref = await colleague.getAttribute('href');
  assert.equal(colleagueHref === '/workspace/direct', true, 'The link opens colleague messaging');
  return colleague;
}

/** Distinguish an invitation without an assistant from a missing model or a pending assignment. */
export async function checkUnassignedChat(page: Page) {
  const notice = setupNotice(page);
  await notice.waitFor();
  const explanation = notice.getByText('You don’t have a personal assistant.');
  assert.equal(await explanation.isVisible(), true, 'Explain why there is no personal assistant');
  return colleagueLink(page);
}

/** Check that a member waiting for a model sees setup advice in place of assistant chat. */
export async function checkBlockedFirstChat(page: Page): Promise<void> {
  const notice = setupNotice(page);
  await notice.waitFor();
  const heading = notice.getByRole('heading', { name: 'Personal chat needs a model' });
  assert.equal(await heading.isVisible(), true, 'The notice names the missing model');
  const advice = notice.getByText('Ask your admin to choose a model and switch on member chats.');
  assert.equal(await advice.isVisible(), true, 'A member is told who can fix it');
  const adminLink = page.getByRole('link', { name: /^(Review chat setup|Set up a model)$/u });
  assert.equal(await adminLink.count(), 0, 'A member is not sent to admin settings');
  const checkAgain = notice.getByRole('button', { name: 'Check again' });
  assert.equal(await checkAgain.isEnabled(), true, 'The member can check again later');
  await colleagueLink(page);
  await checkBlockedWelcome(page);
  const messageBox = composer(page);
  assert.equal(await messageBox.count(), 0, 'Sending is blocked without a model');
  const send = page.getByRole('button', { name: 'Send message', exact: true });
  const enabledControls = page.locator(':enabled');
  const enabledSend = send.and(enabledControls);
  assert.equal(await enabledSend.count(), 0, 'Sending is blocked without a model');
  const attach = page.getByRole('button', { name: 'Attach', exact: true });
  assert.equal(await attach.count(), 0, 'Uploading is blocked without a model');
  const upload = page.locator('input[type="file"]');
  assert.equal(await upload.count(), 0, 'Uploading is blocked without a model');
}

/** Keep session navigation, the welcome transcript and the next welcome step closed. */
async function checkBlockedWelcome(page: Page): Promise<void> {
  const sessions = page.getByRole('navigation', { name: 'Sessions', exact: true });
  assert.equal(await sessions.count(), 0, 'Session navigation is blocked without a model');
  const navigation = page.getByRole('button', { name: 'Open navigation', exact: true });
  assert.equal(await navigation.count(), 0, 'Mobile session navigation is blocked without a model');
  const transcriptName = /^(Saved welcome conversation|Conversation messages)$/u;
  const transcript = page.getByRole('region', { name: transcriptName });
  assert.equal(await transcript.count(), 0, 'The transcript is blocked without a model');
  const question = page.getByText('What would make this week easier?', { exact: true });
  assert.equal(await question.count(), 0, 'The welcome question is blocked without a model');
  const welcomeActions = /^(Continue (with your|without an) assistant|Send answer)$/u;
  const action = page.getByRole('button', { name: welcomeActions });
  assert.equal(await action.count(), 0, 'Assistant welcome actions are blocked without a model');
  const answer = page.getByRole('textbox', { name: 'Your answer', exact: true });
  assert.equal(await answer.count(), 0, 'The welcome composer is blocked without a model');
  const newChat = page.getByRole('link', { name: 'Start a new chat', exact: true });
  assert.equal(await newChat.count(), 0, 'Starting a new chat is blocked without a model');
}

/** Observe message sends from before the admin enables chat until the member has reloaded. */
export function watchMessagePosts(page: Page) {
  const posts: string[] = [];

  /** Count every message send, including requests that fail or receive no response. */
  function record(request: Request): void {
    const address = new URL(request.url());
    const path = address.pathname;
    if (request.method() === 'POST' && messagePath.test(path)) posts.push(path);
  }

  /** Refuse automatic sends before the member presses Enter. */
  function assertNone(): void {
    assert.equal(posts.length, 0, 'No message was sent without being asked');
  }

  /** Require one send to the conversation whose prompt and reply are shown. */
  function assertSingle(conversationId: string): void {
    assert.equal(posts.length, 1, 'Exactly one message POST was made');
    const expectedPath = `/api/conversations/${encodeURIComponent(conversationId)}/messages`;
    assert.equal(posts[0] === expectedPath, true, 'The message was sent to this conversation');
  }

  /** Stop recording once the journey checks have finished. */
  function stop(): void {
    page.off('request', record);
  }

  page.on('request', record);
  return { assertNone, assertSingle, stop };
}

/**
 * Recheck readiness on the waiting page and wait for the next welcome step. Return the
 * provider request count so the caller can check for automatic calls before the first send.
 */
export async function unlockWithoutAutoSend(page: Page, readRequestCount: RequestCounter,
  posts: ReturnType<typeof watchMessagePosts>): Promise<number> {
  posts.assertNone();
  const before = await readRequestCount();
  const notice = setupNotice(page);
  const checkAgain = notice.getByRole('button', { name: 'Check again', exact: true });
  await checkAgain.click();
  await notice.waitFor({ state: 'hidden' });
  const welcome = page.getByRole('button', { name: 'Continue with your assistant', exact: true });
  await welcome.waitFor();
  assert.equal(await welcome.isEnabled(), true, 'Check again makes the welcome action available');
  const after = await readRequestCount();
  posts.assertNone();
  assert.equal(after, before, 'The provider got no call without being asked');
  const replies = agentReplies(page);
  assert.equal(await replies.count(), 0, 'No reply appeared without being asked');
  return before;
}

/** Verify the first conversation shows only the expected prompt and completed answer. */
async function checkTranscript(page: Page, waitMs: number): Promise<void> {
  const replies = agentReplies(page);
  const outcomes = replies.locator('.turn-status');
  const finished = outcomes.filter({ hasText: /^\s*Done\s*$/u });
  const firstFinished = finished.first();
  await firstFinished.waitFor({ timeout: waitMs });
  const prompts = page.getByRole('article', { name: 'Your message', exact: true });
  assert.equal(await prompts.count(), 1, 'Exactly one prompt is shown');
  assert.equal(await replies.count(), 1, 'Exactly one agent reply is shown');
  const promptContent = prompts.locator('.prose');
  const replyContent = replies.locator('.prose');
  assert.equal(await promptContent.isVisible(), true, 'The prompt is visible at this width');
  assert.equal(await replyContent.isVisible(), true, 'The reply is visible at this width');
  const shownPrompt = await promptContent.innerText();
  const shownReply = await replyContent.innerText();
  assert.equal(shownPrompt === firstReplyPrompt, true, 'The prompt matches what the member sent');
  assert.equal(shownReply === fixtureReplyText, true, 'The reply is the fixture answer');
}

/** Read the conversation's address so a copied transcript at a different address cannot pass. */
function conversationInWorkspace(page: Page): string | null {
  const address = new URL(page.url());
  if (address.pathname !== '/workspace') return null;
  return address.searchParams.get('conversation');
}

/** Send the first prompt once, verify the transcript and return the conversation to reload. */
export async function sendFirstReply(page: Page, waitMs: number): Promise<string> {
  const box = composer(page);
  await box.fill(firstReplyPrompt);
  await box.press('Enter');
  await checkTranscript(page, waitMs);
  const conversation = conversationInWorkspace(page);
  assert(conversation, 'The first reply opens a conversation in the workspace');
  return conversation;
}

/** Mark the current page so a reload that kept the old page in memory is caught. */
async function markPage(page: Page) {
  await page.evaluate(`window.${reloadMarker} = true`);
}

/** Check the mark is gone, which shows the page was really loaded again. */
async function pageWasReloaded(page: Page) {
  const markerIsGone = await page.evaluate<boolean>(`window.${reloadMarker} === undefined`);
  return markerIsGone;
}

/** Reload and verify the prompt and reply appear again in the original conversation. */
export async function checkReplyAfterReload(page: Page, waitMs: number,
  conversationId: string): Promise<void> {
  assert.equal(conversationInWorkspace(page) === conversationId, true,
    'The same conversation is open before reload');
  await markPage(page);
  await page.reload();
  assert.equal(await pageWasReloaded(page), true, 'The page was loaded again');
  assert.equal(conversationInWorkspace(page) === conversationId, true,
    'The same conversation is open after reload');
  await checkTranscript(page, waitMs);
  assert.equal(conversationInWorkspace(page) === conversationId, true,
    'The same conversation shows the saved prompt and reply');
}
