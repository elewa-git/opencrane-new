/// <reference lib="dom" />
import './journey-entry.ts';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright';
import { loadAuthConfig } from '@opencrane/auth/config';
import { authEnv } from './config.ts';
import { localOrigin } from './identity.ts';
import { verifyPackageOwner } from './packaged.ts';
import { completeProviderSignIn, testUsers } from './browser-signin.ts';
import { desktopViewer, openMobileSessionPanel, waitForDesktopPixels } from './desktop-journey-ui.ts';
import { sendUploadedMessage } from './browser-upload-message.ts';
import { admitTerminalMember, createTerminalMemberChat, refuseOtherTerminal }
  from './terminal-journey-member.ts';

assert.equal(process.env['DEV_STACK_ID'], '1');
await verifyPackageOwner();
const output = 'docs/process/work-term-1217-s1/rework-1';
const directoryOptions = { recursive: true };
await mkdir(output, directoryOptions);
const authSettings = await authEnv();
const auth = loadAuthConfig(authSettings);
const users = await testUsers();
const browserOptions = { headless: true };
const browser = await chromium.launch(browserOptions);
const results: object[] = [];
const ownerChats: string[] = [];

async function signIn(page: Page, role: 'owner' | 'member' = 'owner'): Promise<void> {
  const user = users[role];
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
}

async function captureLiveFrames(page: Page, width: number): Promise<void> {
  // Record separate updates because command text can appear before its first output line.
  for (let frame = 0; frame < 10; frame++) {
    await capture(page, `live-${frame}`, width);
    await page.waitForTimeout(250);
  }
}

async function closeViewer(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  if (page.viewportSize()?.width === 390) {
    await page.keyboard.press('Escape');
  }
}

async function sendCommand(page: Page): Promise<void> {
  const composerOptions = { name: 'Message your agent' };
  const composer = page.getByRole('textbox', composerOptions);
  await composer.fill('TERMINAL_MIRROR_PROOF Please run a command that prints output.');
  const sendOptions = { name: 'Send message', exact: true };
  const send = page.getByRole('button', sendOptions);
  await send.click();
}

async function startChat(page: Page): Promise<void> {
  await signIn(page);
  await page.goto(`${localOrigin}/workspace`);
  const composerOptions = { name: 'Message your agent' };
  const composer = page.getByRole('textbox', composerOptions);
  await composer.waitFor();
  const exact = { exact: true };
  const sessionsLoaded = page.getByText('Sessions loaded', exact);
  const attached = { state: 'attached' as const };
  await sessionsLoaded.waitFor(attached);
  await page.keyboard.press('Control+n');
  const draft = page.getByText('Draft', exact);
  await draft.waitFor();
  await sendUploadedMessage(page, 'Hello.', 'Hello from your computer.');
}

async function checkWidth(width: number): Promise<void> {
  const options = { viewport: { width, height: 900 } };
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  try {
    await startChat(page);
    await watch(page);
    await capture(page, 'idle', width);
    await closeViewer(page);
    const replyOptions = { name: 'Agent reply', exact: true };
    const replies = page.getByRole('article', replyOptions);
    const previousReplies = await replies.count();
    await sendCommand(page);
    await watch(page);
    await captureLiveFrames(page, width);
    await closeViewer(page);
    const reply = replies.nth(previousReplies);
    const doneOptions = { exact: true };
    const done = reply.getByText('Done', doneOptions);
    const completionOptions = { timeout: 120_000 };
    await done.waitFor(completionOptions);
    await watch(page);
    await capture(page, 'result', width);
    const viewer = desktopViewer(page);
    const display = viewer.getByLabel('Read-only computer display');
    assert(await display.isVisible(), 'The computer view stays read-only');
    const inputs = viewer.locator('input, textarea');
    assert.equal(await inputs.count(), 0);
    const address = new URL(page.url());
    const conversation = address.searchParams.get('conversation');
    assert(conversation);
    ownerChats.push(conversation);
    const result = { width, result: 'CAPTURED', conversationPresent: true };
    results.push(result);
    console.log(`CAPTURED terminal journey at ${width} px`);
  } catch (error) {
    await capture(page, 'failed', width);
    throw error;
  } finally {
    await context.close();
  }
}

async function checkSignedOut(): Promise<void> {
  const options = { viewport: { width: 1280, height: 900 } };
  const context = await browser.newContext(options);
  try {
    const headers = { origin: localOrigin, 'x-opencrane-view': '1' };
    const request = { headers };
    const refusal = await context.request.post(
      `${localOrigin}/api/conversations/unreadable/view`, request);
    assert.equal(refusal.status(), 403, 'A signed-out person cannot open a computer view');
    const page = await context.newPage();
    await page.goto(localOrigin);
    const signInOptions = { name: 'Continue with single sign-on', exact: true };
    const button = page.getByRole('button', signInOptions);
    await button.waitFor();
    const canvas = page.locator('canvas');
    assert.equal(await canvas.count(), 0);
    await capture(page, 'sign-in-required', 1280);
    const result = { step: 'signed-out viewer refusal', result: 'PASS', status: refusal.status() };
    results.push(result);
  } finally {
    await context.close();
  }
}

async function checkAdmittedMember(): Promise<void> {
  const ownerContext = await browser.newContext();
  const memberContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const member = await memberContext.newPage();
  try {
    await signIn(owner);
    await signIn(member, 'member');
    await admitTerminalMember(owner, member);
    const ownChat = await createTerminalMemberChat(member);
    for (const width of [1280, 390]) {
      const viewport = { width, height: 900 };
      await member.setViewportSize(viewport);
      // Check every chat created for this computer, so a refusal cannot hide another readable chat.
      for (const otherChat of ownerChats) {
        const refusal = await refuseOtherTerminal(member, ownChat, otherChat);
        const result = { step: 'admitted member refusal', width, ...refusal };
        results.push(result);
      }
      await capture(member, 'admitted-member-refused', width);
      console.log(`PASS admitted member refused the other computer at ${width} px`);
    }
  } catch (error) {
    await capture(member, 'admission-failed', member.viewportSize()?.width ?? 1280);
    throw error;
  } finally {
    await memberContext.close();
    await ownerContext.close();
  }
}

try {
  await checkWidth(1280);
  await checkWidth(390);
  await checkSignedOut();
  await checkAdmittedMember();
  const summary = { results, provider: 'free stand-in', spentCents: 0 };
  await writeFile(`${output}/results.json`, JSON.stringify(summary, null, 2) + '\n');
} finally {
  await browser.close();
}
