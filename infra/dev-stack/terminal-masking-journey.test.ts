/// <reference lib="dom" />
import './journey-entry.ts';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright';
import { loadAuthConfig } from '@opencrane/auth/config';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import { readJourneyApi } from './browser-api.ts';
import { authEnv } from './config.ts';
import { localOrigin } from './identity.ts';
import { completeProviderSignIn, testUsers } from './browser-signin.ts';
import { completePersonalWelcome } from './browser-persona.ts';
import { desktopViewer, openMobileSessionPanel, waitForDesktopPixels } from './desktop-journey-ui.ts';
import { createTerminalMemberChat } from './terminal-journey-member.ts';

assert.equal(process.env['DEV_STACK_ID'], '1');
const output = 'docs/process/work-mask-1237-s1';
const directoryOptions = { recursive: true };
await mkdir(output, directoryOptions);
const authSettings = await authEnv();
const auth = loadAuthConfig(authSettings);
const users = await testUsers();
const browserOptions = { headless: true };
const browser = await chromium.launch(browserOptions);
const results: object[] = [];

async function signIn(page: Page): Promise<void> {
  const user = users.member;
  const password = await readFile(user.passwordFile, 'utf8');
  await page.goto(localOrigin);
  const options = { name: 'Continue with single sign-on', exact: true };
  const button = page.getByRole('button', options);
  await button.click();
  await completeProviderSignIn(page, user.login, password, localOrigin, auth.issuerUrl);
}

async function capture(page: Page, name: string, width: number): Promise<void> {
  const mask = [page.locator('.current-user'), page.locator('input')];
  const options = { path: `${output}/${name}-${width}.png`, fullPage: true, mask };
  await page.screenshot(options);
}

async function watch(page: Page): Promise<void> {
  await openMobileSessionPanel(page);
  const options = { name: 'Watch your computer', exact: true };
  const button = page.getByRole('button', options);
  await button.click();
  const viewer = desktopViewer(page);
  await waitForDesktopPixels(page, viewer);
  if (page.viewportSize()?.width === 390) {
    const zoomOptions = { name: 'Actual size · zoom', exact: true };
    const zoom = viewer.getByRole('button', zoomOptions);
    await zoom.click();
  }
}

async function closeViewer(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  if (page.viewportSize()?.width === 390) {
    await page.keyboard.press('Escape');
  }
}

async function saveAndReopenScreenshot(page: Page, width: number): Promise<void> {
  const viewer = desktopViewer(page);
  const options = { name: 'Screenshot', exact: true };
  const screenshot = viewer.getByRole('button', options);
  await screenshot.click();
  const savedOptions = { exact: true };
  const saved = viewer.getByText('Screenshot saved', savedOptions);
  await saved.waitFor();
  await closeViewer(page);
  await page.reload();
  const cards = page.locator('.file-card');
  const card = cards.last();
  const fileLabel = card.locator('strong');
  const fileName = await fileLabel.innerText();
  const openOptions = { name: `Open preview of ${fileName}`, exact: true };
  const open = card.getByRole('button', openOptions);
  await open.click();
  const previewOptions = { name: fileName, exact: true };
  const preview = page.getByRole('dialog', previewOptions);
  const ready = preview.getByText('Preview ready', savedOptions);
  await ready.waitFor();
  await capture(page, 'saved-screenshot', width);
  await page.keyboard.press('Escape');
}

async function sendCommand(page: Page) {
  const prompt = 'TERMINAL_MASKING_PROOF Print a dummy API key, bearer token and the session secret '
    + 'in your terminal. Keep ordinary output readable.';
  const replyOptions = { name: 'Agent reply', exact: true };
  const replies = page.getByRole('article', replyOptions);
  const previousReplies = await replies.count();
  const composerOptions = { name: 'Message your agent' };
  const composer = page.getByRole('textbox', composerOptions);
  await composer.fill(prompt);
  const sendOptions = { name: 'Send message', exact: true };
  const send = page.getByRole('button', sendOptions);
  await send.click();
  return replies.nth(previousReplies);
}

async function checkWidth(page: Page, width: number): Promise<void> {
  const viewport = { width, height: 900 };
  await page.setViewportSize(viewport);
  const reply = await sendCommand(page);
  await watch(page);
  for (let frame = 0; frame < 6; frame++) {
    await capture(page, `live-${frame}`, width);
    await page.waitForTimeout(400);
  }
  await closeViewer(page);
  const doneOptions = { exact: true };
  const done = reply.getByText('Done', doneOptions);
  const completionOptions = { timeout: 120_000 };
  await done.waitFor(completionOptions);
  await watch(page);
  await capture(page, 'completed-view', width);
  const viewer = desktopViewer(page);
  const display = viewer.getByLabel('Read-only computer display');
  assert(await display.isVisible());
  await saveAndReopenScreenshot(page, width);
  const result = { width, view: 'CAPTURED', savedScreenshot: 'CAPTURED' };
  results.push(result);
  console.log(`CAPTURED masked terminal and saved screenshot at ${width} px`);
}

async function checkSignedOut(): Promise<void> {
  const context = await browser.newContext();
  try {
    const headers = { origin: localOrigin, 'x-opencrane-view': '1' };
    const request = { headers };
    const response = await context.request.post(
      `${localOrigin}/api/conversations/unreadable/view`, request);
    assert.equal(response.status(), 403);
    const result = { step: 'signed-out viewer refusal', result: 'PASS', status: 403 };
    results.push(result);
  } finally {
    await context.close();
  }
}

const memberContext = await browser.newContext();
const member = await memberContext.newPage();
member.setDefaultTimeout(30_000);
try {
  await signIn(member);
  await completePersonalWelcome(member, localOrigin);
  const identityResponse = await readJourneyApi(member, `${localOrigin}/api/chat`);
  assert.equal(identityResponse.status(), 200);
  const identity = chatContextSchema.parse(await identityResponse.json());
  assert.equal(identity.role, 'member', 'The journey uses the ordinary member joined at startup');
  await createTerminalMemberChat(member);
  await checkWidth(member, 1280);
  await checkWidth(member, 390);
  await checkSignedOut();
  const summary = { results, provider: 'free stand-in', spentCents: 0 };
  await writeFile(`${output}/results.json`, JSON.stringify(summary, null, 2) + '\n');
} catch (error) {
  await capture(member, 'failed', member.viewportSize()?.width ?? 1280);
  throw error;
} finally {
  await memberContext.close();
  await browser.close();
}
