/** @file Exercise tool approval in Chromium against a running Server and the built Web app. */

import { mkdir, readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Browser, Locator, Page, Route } from 'playwright';
import { expect } from 'vitest';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { members } from '@opencrane/projections-people-members';
import { approvalFixture } from './approval-fixture.ts';
import type { ApprovalFixture } from './approval-fixture.types.ts';

const workspace = '/workspace?conversation=conversation';
const approvalPath = '**/api/conversations/conversation/approvals';
const captureFolder = 'docs/design/chat/comparison/p3-2';
const phoneWidth = 390;
const desktopWidth = 1280;
const minimumTarget = 44;
const minimumPhoneButton = 280;
const pageHeight = 900;
const applicationEntry = '/index.html';
const binaryFallback = 'application/octet-stream';
const commandMethod = 'POST';
const mediaTypes = new Map<string, string>([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
  ['.css', 'text/css'],
  ['.woff2', 'font/woff2'],
]);

/** Serve the compiled browser app on the fixture's origin without opening arbitrary files. */
async function serveWeb(request: FastifyRequest, reply: FastifyReply)
{
  const path = request.url === workspace ? applicationEntry : request.url;
  if (!/^\/[\w./-]+$/u.test(path) || path.includes('..'))
  {
    reply.code(404);
    return reply.send();
  }

  const root = resolve('apps/web/dist/web/browser');
  const content = await readFile(root + path);
  const type = mediaTypes.get(extname(path)) ?? binaryFallback;
  reply.type(type);
  return reply.send(content);
}

/** Use the same authenticated conversation for the browser, Server and the gateway call. */
async function openReview(page: Page, setup: ApprovalFixture): Promise<void>
{
  for (const projection of [members, computers, conversations])
  {
    await setup.runner.initialise(projection);
    await setup.runner.run(projection);
  }

  setup.app.get('/*', serveWeb);
  const address = { host: '127.0.0.1', port: 0 };
  const origin = await setup.app.listen(address);
  setup.config.redirectUri = origin + '/auth/callback';
  const name = setup.config.cookieName;
  const session = setup.headers();
  const value = session.cookie.slice(name.length + 1);
  const cookie = { name, value, url: origin };
  const context = page.context();
  await context.addCookies([cookie]);
  await setup.call();
  await page.goto(origin + workspace);
  const approve = allowOnce(page);
  await approve.waitFor();
  await page.evaluate('document.fonts.ready');
}

/** Include the action name so the test cannot select the lasting permission. */
function allowOnce(page: Page): Locator
{
  const choice = { name: 'Allow once: Update order note', exact: true };
  return page.getByRole('button', choice);
}

/** Keep the full reviewed integer visible and every action usable on a touch screen. */
async function checkControls(page: Page, width: number): Promise<void>
{
  const ledger = page.locator('.approval-ledger');
  expect(await ledger.innerText()).toContain('9007199254740993');
  const card = page.locator('.approval.pending');

  /** Count overflow on the card even when the document itself has no scrollbar. */
  function fits(element: Element): boolean
  {
    return element.scrollWidth <= element.clientWidth;
  }

  expect(await card.evaluate(fits)).toBe(true);
  const actions = card.locator('button, a[href]');
  const controls = await actions.all();
  expect(controls).toHaveLength(4);
  for (const control of controls)
  {
    const box = await control.boundingBox();
    const label = await control.innerText();
    expect(box?.width, label).toBeGreaterThanOrEqual(minimumTarget);
    expect(box?.height, label).toBeGreaterThanOrEqual(minimumTarget);
  }

  if (width === phoneWidth)
  {
    const primary = card.locator('.approve');
    const box = await primary.boundingBox();
    expect(box?.width).toBeGreaterThan(minimumPhoneButton);
  }
}

/** Wait for Server to require a new sign-in before offering the sign-in link. */
async function checkSignIn(page: Page, setup: ApprovalFixture): Promise<void>
{
  const link = { name: 'Sign in again to approve', exact: true };
  const challenge = page.getByRole('link', link);
  expect(await challenge.count()).toBe(0);
  const approve = allowOnce(page);
  await approve.click();
  await challenge.waitFor();
  expect(await challenge.count()).toBe(1);
  expect(await challenge.getAttribute('href')).toContain('approval=');
  expect(setup.received()).toBe(0);
  await checkControls(page, phoneWidth);
}

/** Lose the first POST and keep reads available for an explicit status check. */
async function loseDecision(route: Route): Promise<void>
{
  const request = route.request();
  if (request.method() === commandMethod)
    await route.abort('connectionfailed');
  else
    await route.continue();
}

/** A lost reply must lock the control until a read confirms that the request is open. */
async function checkLostReply(page: Page): Promise<void>
{
  await page.reload();
  const approve = allowOnce(page);
  await approve.waitFor();
  await page.route(approvalPath, loseDecision);
  await approve.click();
  const message = page.locator('.decision-status');
  const uncertain = { hasText: 'Decision not confirmed' };
  const warning = message.filter(uncertain);
  await warning.waitFor();
  expect(await approve.isDisabled()).toBe(true);
  await page.unroute(approvalPath, loseDecision);
  const check = { name: 'Check status', exact: true };
  const checkStatus = page.getByRole('button', check);
  await checkStatus.click();
  const stillOpen = { hasText: 'The server shows this approval still open' };
  const restored = message.filter(stillOpen);
  await restored.waitFor();
  expect(await approve.isEnabled()).toBe(true);
}

/** Hold the real request until the person can see the submitting state. */
async function checkPendingDecision(page: Page): Promise<void>
{
  const gate = Promise.withResolvers<void>();

  /** Let every status read proceed while the single command is pending. */
  async function holdDecision(route: Route): Promise<void>
  {
    const request = route.request();
    if (request.method() === commandMethod)
      await gate.promise;
    await route.continue();
  }

  await page.route(approvalPath, holdDecision);
  try
  {
    const approve = allowOnce(page);
    await approve.click();
    const pending = { hasText: 'Approving…' };
    const submitting = approve.filter(pending);
    await submitting.waitFor();
    expect(await approve.isDisabled()).toBe(true);
  }
  finally
  {
    gate.resolve();
  }

  const terminal = page.locator('.approval-terminal');
  await terminal.waitFor();
  expect(await terminal.innerText()).toContain('Approved');
  await page.waitForFunction("document.activeElement?.classList.contains('approval-terminal')");
  await page.unroute(approvalPath, holdDecision);
}

/** Confirm that a reload restores the saved result and a second call cannot use it again. */
async function checkUse(page: Page, setup: ApprovalFixture): Promise<void>
{
  await page.reload();
  const terminal = page.locator('.approval-terminal');
  await terminal.waitFor();
  const approve = page.locator('.approve');
  expect(await approve.count()).toBe(0);
  const first = await setup.call();
  const repeated = await setup.call();
  expect(first.status).toBe(200);
  expect(repeated.status).toBe(403);
  expect(setup.received()).toBe(1);

  await page.reload();
  const used = { hasText: 'used once' };
  const usedOnce = terminal.filter(used);
  await usedOnce.waitFor();
  expect(await terminal.getAttribute('data-state')).toBe('outcome_unknown');
}

/** Use a fresh gateway request for each width and authentication condition. */
async function exerciseApproval(browser: Browser, width: number, stepUp: boolean): Promise<void>
{
  const setup = await approvalFixture(stepUp);
  const options = { viewport: { width, height: pageHeight }, reducedMotion: 'reduce' } as const;
  const page = await browser.newPage(options);
  try
  {
    await openReview(page, setup);
    await checkControls(page, width);
    if (stepUp)
    {
      await checkSignIn(page, setup);
      return;
    }
    const requested = { path: `${captureFolder}/requested-${width}.png`, fullPage: true };
    await page.screenshot(requested);
    await checkLostReply(page);
    await checkPendingDecision(page);
    await checkUse(page, setup);
    const used = { path: `${captureFolder}/used-${width}.png`, fullPage: true };
    await page.screenshot(used);
  }
  finally
  {
    await page.close();
    await setup.close();
  }
}

/** Exercise the production browser build against an isolated Server and gateway. */
export async function checkBrowserApprovals(): Promise<void>
{
  const { chromium } = await import('playwright');
  const directory = { recursive: true };
  await mkdir(captureFolder, directory);
  const browser = await chromium.launch();
  try
  {
    await exerciseApproval(browser, phoneWidth, true);
    await exerciseApproval(browser, desktopWidth, false);
    await exerciseApproval(browser, phoneWidth, false);
  }
  finally
  {
    await browser.close();
  }
}
