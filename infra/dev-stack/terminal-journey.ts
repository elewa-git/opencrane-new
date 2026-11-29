/// <reference lib="dom" />
import './journey-entry.ts';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright';
import { loadAuthConfig } from '@opencrane/auth';
import { authEnv } from './config.ts';
import { localOrigin } from './identity.ts';
import { verifyPackageOwner } from './packaged.ts';
import { completeProviderSignIn, testUsers } from './browser-signin.ts';
import { desktopViewer, openMobileSessionPanel, waitForDesktopPixels } from './desktop-journey-ui.ts';
import { sendUploadedMessage } from './browser-upload-message.ts';

assert.equal(process.env['DEV_STACK_ID'], '1');
await verifyPackageOwner();
const output = 'docs/process/work-term-1217-s1';
await mkdir(output, { recursive: true });
const auth = loadAuthConfig(await authEnv());
const users = await testUsers();
const password = await readFile(users.owner.passwordFile, 'utf8');
const browser = await chromium.launch({ headless: true });
const results: object[] = [];

async function signIn(page: Page): Promise<void> {
  await page.goto(localOrigin);
  await page.getByRole('button', { name: 'Continue with single sign-on', exact: true }).click();
  await completeProviderSignIn(page, users.owner.login, password, localOrigin, auth.issuerUrl);
}

async function capture(page: Page, name: string, width: number): Promise<void> {
  const mask = [page.locator('.current-user'), page.locator('input')];
  await page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true, mask });
}

async function watch(page: Page): Promise<void> {
  await openMobileSessionPanel(page);
  await page.getByRole('button', { name: 'Watch your computer', exact: true }).click();
  await waitForDesktopPixels(page, desktopViewer(page));
}

function canvasImage(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL();
}

function desktopChanged(previous: string): boolean {
  const canvas = document.querySelector<HTMLCanvasElement>('dialog[open] canvas');
  return canvas !== null && canvas.toDataURL() !== previous;
}

async function closeViewer(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  if (page.viewportSize()?.width === 390) await page.keyboard.press('Escape');
}

async function sendCommand(page: Page): Promise<void> {
  const composer = page.getByRole('textbox', { name: 'Message your agent' });
  await composer.fill('TERMINAL_MIRROR_PROOF Please run a command that prints output.');
  await page.getByRole('button', { name: 'Send message', exact: true }).click();
}

async function checkWidth(width: number): Promise<void> {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  try {
    await signIn(page);
    await page.goto(`${localOrigin}/workspace`);
    await page.getByRole('textbox', { name: 'Message your agent' }).waitFor();
    const sessionsLoaded = page.getByText('Sessions loaded', { exact: true });
    await sessionsLoaded.waitFor({ state: 'attached' });
    await page.keyboard.press('Control+n');
    await page.getByText('Draft', { exact: true }).waitFor();
    await sendUploadedMessage(page, 'Hello.', 'Hello from your computer.');
    await watch(page);
    await capture(page, 'idle', width);
    const idlePixels = await desktopViewer(page).locator('canvas').evaluate(canvasImage);
    await closeViewer(page);
    const replies = page.getByRole('article', { name: 'Agent reply', exact: true });
    const previousReplies = await replies.count();
    await sendCommand(page);
    await watch(page);
    await page.waitForFunction(desktopChanged, idlePixels);
    await capture(page, 'live', width);
    const before = await desktopViewer(page).locator('canvas').evaluate(canvasImage);
    await closeViewer(page);
    const reply = replies.nth(previousReplies);
    await reply.getByText('Done', { exact: true }).waitFor({ timeout: 120_000 });
    await watch(page);
    const after = await desktopViewer(page).locator('canvas').evaluate(canvasImage);
    assert.notEqual(after, before, 'The desktop changes when the command finishes');
    await capture(page, 'result', width);
    const display = desktopViewer(page).getByLabel('Read-only computer display');
    assert(await display.isVisible(), 'The computer view stays read-only');
    assert.equal(await desktopViewer(page).locator('input, textarea').count(), 0);
    const address = new URL(page.url());
    const conversation = address.searchParams.get('conversation');
    results.push({ width, result: 'PASS', conversationPresent: Boolean(conversation) });
    console.log(`PASS terminal journey captured at ${width} px`);
  } catch (error) {
    await capture(page, 'failed', width);
    throw error;
  } finally {
    await context.close();
  }
}

try {
  await checkWidth(1280);
  await checkWidth(390);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const refusal = await context.request.post(`${localOrigin}/api/conversations/unreadable/view`, {
    headers: { origin: localOrigin, 'x-opencrane-view': '1' },
  });
  assert.equal(refusal.status(), 403, 'A signed-out person cannot open a computer view');
  const signedOut = await context.newPage();
  await signedOut.goto(`${localOrigin}/workspace`);
  await signedOut.getByRole('button', { name: 'Continue with single sign-on', exact: true }).waitFor();
  assert.equal(await signedOut.locator('canvas').count(), 0);
  await capture(signedOut, 'sign-in-required', 1280);
  results.push({ step: 'signed-out viewer refusal', result: 'PASS', status: refusal.status() });
  await context.close();
  await writeFile(`${output}/results.json`, JSON.stringify({ results }, null, 2) + '\n');
} finally {
  await browser.close();
}
