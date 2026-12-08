import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import type { APIResponse, Locator, Page, Response } from 'playwright';
import { loadAuthConfig } from '@opencrane/auth';
import { chatContextSchema, chatFeedSchema, modelAccessResponseSchema, type ModelAccessResponse }
  from '@opencrane/protocol';
import { modelForTask } from '@opencrane/models';
import { browserSessions } from './browser-signin.ts';
import { authEnv, readEnv, root } from './config.ts';
import { requireAutomatedJourney, requireStandInJourney } from './journey-guard.ts';
import { requireStageBStack } from './stage-b-guard.ts';

requireAutomatedJourney();
const claimedId = process.env['DEV_STACK_ID'];
assert(claimedId);
await requireStageBStack(claimedId, claimedId, homedir(), root);
const settings = await readEnv('settings');
requireStandInJourney(settings);
const origin = settings['ORIGIN'];
assert(origin);
const screenshots = `${root}/docs/process/work-models-104-s1/screenshots`;
await mkdir(screenshots, { recursive: true });
const config = loadAuthConfig(await authEnv());
const sessions = await browserSessions(config, origin);
const admin = sessions.ownerPage;
const model = modelForTask('chat_turn');

async function capture(page: Page, name: string) {
  const emails = page.getByText(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu);
  const credentials = page.locator('input[type=email], input[type=password]');
  const mask = [emails, credentials];
  await page.screenshot({ path: `${screenshots}/${name}.png`, fullPage: true, mask });
}

async function openAccess(width: number): Promise<Locator> {
  await admin.setViewportSize({ width, height: 900 });
  await admin.goto(`${origin}/org/models`);
  const rows = admin.locator('.model-table-row');
  const row = rows.filter({ hasText: model });
  const accessButton = row.getByRole('button', { name: 'Access', exact: true });
  await accessButton.click();
  const editor = admin.getByRole('dialog', { name: `Access · ${model}`, exact: true });
  const heading = editor.getByRole('heading', { name: 'Add access', exact: true });
  await heading.waitFor();
  return editor;
}

async function saveAccess(editor: Locator) {
  const saved = admin.waitForResponse(isAccessWrite);
  const saveButton = editor.getByRole('button', { name: 'Save access', exact: true });
  await saveButton.click();
  const response = await saved;
  assert.equal(response.status(), 200);
  const savedNotice = editor.getByText('Saved', { exact: true });
  await savedNotice.waitFor();
}

function isAccessWrite(response: Response) {
  const path = `/api/org/models/${model}/access`;
  return new URL(response.url()).pathname === path && response.request().method() === 'POST';
}

async function removeMember(editor: Locator, memberName: string) {
  const rows = editor.locator('article');
  const memberRow = rows.filter({ hasText: memberName });
  const removeButton = memberRow.getByRole('button', { name: 'Remove', exact: true });
  await removeButton.click();
  await saveAccess(editor);
}

async function grantMember(editor: Locator, memberName: string) {
  function isCandidateRead(response: Response) {
    return new URL(response.url()).pathname === `/api/org/models/${model}/access/candidates`;
  }
  const candidates = admin.waitForResponse(isCandidateRead);
  const peopleButton = editor.getByRole('button', { name: 'Person', exact: true });
  await peopleButton.click();
  const response = await candidates;
  assert.equal(response.status(), 200);
  const rows = editor.locator('article');
  const matches = rows.filter({ hasText: memberName });
  const candidate = matches.last();
  const grantButton = candidate.getByRole('button', { name: 'Grant', exact: true });
  await grantButton.click();
  await saveAccess(editor);
}

async function sendMessage(page: Page, prompt: string) {
  const composer = page.getByRole('textbox', { name: 'Message your agent' });
  await composer.fill(prompt);
  await composer.press('Enter');
}

async function checkChat(page: Page, width: number) {
  await page.goto(`${origin}/workspace`);
  const composer = page.getByRole('textbox', { name: 'Message your agent' });
  await composer.waitFor();
  await page.keyboard.press('Control+n');
  const draft = page.getByText('Draft', { exact: true });
  await draft.waitFor();
  await sendMessage(page, `Say hello briefly at ${width}px.`);
  const reply = page.getByRole('article', { name: 'Agent reply', exact: true });
  const answer = reply.filter({ hasText: 'Hello from your computer.' });
  await answer.waitFor();
  const completed = reply.getByText('Done', { exact: true });
  await completed.waitFor();
  const address = new URL(page.url());
  const conversation = address.searchParams.get('conversation');
  assert(conversation);
  const response = await page.request.get(`${origin}/api/conversations/${conversation}/messages`);
  assert.equal(response.status(), 200);
  const feed = chatFeedSchema.parse(await response.json());
  function usesSelectedModel(row: typeof feed.rows[number]) {
    return row.type === 'agent.turn_started' && row.data['model'] === model;
  }
  assert(feed.rows.some(usesSelectedModel), 'The saved turn uses the granted chat model');
  await capture(page, `member-reply-${width}`);
}

async function checkRefusal(page: Page, width: number) {
  await sendMessage(page, `Try again after access was removed at ${width}px.`);
  const refusal = page.getByText('You no longer have access', { exact: true });
  await refusal.waitFor();
  await capture(page, `member-refusal-${width}`);
}

try {
  const contextReply = await sessions.memberPages[0]!.request.get(`${origin}/api/chat`);
  assert.equal(contextReply.status(), 200);
  const member = chatContextSchema.parse(await contextReply.json());
  const memberName = member.displayName;
  assert(memberName);
  const roleReply = await admin.request.get(`${origin}/api/chat`);
  assert.equal(roleReply.status(), 200);
  assert.equal(chatContextSchema.parse(await roleReply.json()).role, 'admin');
  for (const width of [1280, 390]) {
    const page = sessions.memberPages[width === 390 ? 0 : 1]!;
    let editor = await openAccess(width);
    // Remove the fresh installation's initial grant so Grant proves a real change.
    const accessReply: APIResponse = await admin.request.get(
      `${origin}/api/org/models/${model}/access`);
    assert.equal(accessReply.status(), 200);
    const access: ModelAccessResponse = modelAccessResponseSchema.parse(await accessReply.json());
    function isGrantedMember(grant: ModelAccessResponse['grants'][number]) {
      return grant.granteeId === member.memberId && grant.state === 'granted';
    }
    if (access.grants.some(isGrantedMember)) {
      await removeMember(editor, memberName);
      editor = await openAccess(width);
    }
    await grantMember(editor, memberName);
    await capture(admin, `admin-grant-${width}`);
    await checkChat(page, width);
    editor = await openAccess(width);
    await removeMember(editor, memberName);
    await capture(admin, `admin-remove-${width}`);
    await checkRefusal(page, width);
    console.log(`PASS ${width}px: admin grants model; member replies; admin removes; member refused`);
  }
  console.log('PASS model access journey; real provider cost: 0 cents');
} catch (error) {
  await capture(admin, 'admin-failure');
  for (const page of sessions.memberPages) {
    await capture(page, `member-failure-${page.viewportSize()?.width}`);
  }
  throw error;
} finally {
  await sessions.browser.close();
}
