/** @file Check integration settings and recovery through Chromium and the Web proxy. */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { chromium, type Page, type Response } from 'playwright';
import { stripVTControlCharacters } from 'node:util';
import type { Request, Locator, BrowserContext } from 'playwright';

import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import { encodeSession } from '@opencrane/auth/session';
import { pgDb } from '@opencrane/projections/postgres';
import { members } from '@opencrane/projections/members';
import { messageObjectSchema } from '@opencrane/protocol-json';

import { checkSpendingEditor } from '../../../support/budgets/spending-journey.ts';
import { installWorker } from '../../../../../../infra/dev-stack/test/installation.ts';
import {
  ActorId, AccessRole, SharedEvent, HttpMethod,
} from '../../../conversations/examples.ts';
import { IntegrationExample } from '../support/examples.ts';
import { AdministrationExample } from '../../../support/tools/administration/examples.ts';
import {
  config, fga, dbs, nats, app, runner, authorisation, useIntegrationServices, fixture,
  append,
} from '../../../support/tools/administration/installation.ts';
import {
  prepareReviewedOdooCatalogue,
} from '../../../support/tools/administration/catalogue.ts';

useIntegrationServices();

const registerApi = '/api/org/integrations';
const toolsApi = '/odoo/tools';
const minimumTargetHeight = 44;
const widePage = { width: 1280, height: 900 };
const narrowPage = { width: 390, height: 900 };
const reviewTimeoutMs = 10_000;
const browserTimeoutMs = 120_000;

/** Keep the signed-in view and the fresh-page view on the same installation. */
function registerResponse(response: Response)
{
  const url = response.url();
  return url.endsWith(registerApi);
}

/** Identify a registration separately from the request that reloads the register. */
function registeredServer(response: Response)
{
  const request = response.request();
  return request.method() === HttpMethod.Write && registerResponse(response);
}

/** Wait for the server’s tool settings before reading the editor. */
function readsTools(response: Response)
{
  const url = response.url();
  return url.endsWith(toolsApi);
}

/** Capture the command that changes a tool mode, independently of any later read. */
function savedTools(response: Response)
{
  const request = response.request();
  return request.method() === HttpMethod.Write && readsTools(response);
}

/** Wait for the first visible row after navigating back to the register. */
async function registerRows(page: Page)
{
  const rows = page.locator('.register-row');
  const first = rows.first();
  await first.waitFor();
  return rows;
}

/** Return to the register through the navigation link a member would use. */
async function returnToRegister(page: Page)
{
  const link = page.getByRole('link', { name: 'Integrations', exact: true });
  await link.click();
  await registerRows(page);
}

/** Verify each small-screen control leaves enough room for a touch target. */
async function checkControlHeight(controls: Locator)
{
  const count = await controls.count();
  for (let index = 0; index < count; index++) {
    const control = controls.nth(index);
    const box = await control.boundingBox();
    assert.ok(box && box.height >= minimumTargetHeight);
  }
}

/** Load the register and save the mobile and desktop views of the catalogue search. */
async function openRegister(page: Page, base: string)
{
  const apiResponse = page.waitForResponse(registerResponse);
  await page.goto(`${base}/org/integrations`);
  const response = await apiResponse;
  assert.equal(response.status(), 200);
  const rows = await registerRows(page);
  assert.equal(await rows.count(), 6);
  const add = page.getByRole('link', { name: 'Add an integration', exact: true });
  await add.click();
  const search = page.getByLabel('Find an app by name');
  await search.waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    await page.screenshot({ path: `/tmp/p3-3-source-${width}.png`, fullPage: true });
  }
}

/** Discover a server, lose its reply and recover status without submitting it twice. */
async function discoverServer(page: Page)
{
  const remote = page.getByRole('radio', { name: /Remote server/ });
  await remote.check();
  const address = page.getByLabel('Server URL', { exact: true });
  await address.fill('https://mcp.example.test/mcp');
  const registrations: string[] = [];

  /** Count submissions separately from status checks during recovery. */
  function recordRegistration(request: Request)
  {
    const url = request.url();
    if (request.method() === HttpMethod.Write && url.endsWith(registerApi))
      registrations.push(url);
  }
  page.on('request', recordRegistration);
  const registered = page.waitForResponse(registeredServer);
  const discover = page.getByRole('button', { name: 'Continue and discover tools', exact: true });
  await discover.click();
  const reply = await registered;
  assert.equal(reply.status(), 202);
  await page.reload();
  const missingReply = page.getByText('Outcome unknown', { exact: false });
  await missingReply.waitFor();

  /** Use the saved command to find discovery results after reloading the page. */
  async function checkInventory()
  {
    const status = page.getByRole('button', { name: 'Check status', exact: true });
    await status.click();
    const region = page.getByRole('region', { name: 'Tool inventory' });
    assert.equal(await region.count(), 1);
  }
  await vi.waitFor(checkInventory, { timeout: reviewTimeoutMs });
  assert.equal(registrations.length, 1);
  const counts = page.getByText('2 tools discovered · 0 allowed');
  await counts.waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    if (width <= 700) {
      const controls = page.locator('oc-mcp-install button, oc-mcp-install a, '
        + 'oc-mcp-install input[type="url"], oc-mcp-install .source-card, '
        + 'oc-mcp-install summary');
      await checkControlHeight(controls);
    }
    await page.screenshot({ path: `/tmp/p3-3-review-${width}.png`, fullPage: true });
  }
}

/** Require sign-in for a protected server without offering its tools. */
async function discoverProtectedServer(page: Page)
{
  const add = page.getByRole('button', { name: 'Add another server' });
  await add.click();
  const address = page.getByLabel('Server URL', { exact: true });
  await address.fill('https://mcp.example.test/protected');
  const discover = page.getByRole('button', { name: 'Continue and discover tools', exact: true });
  await discover.click();

  /** Match the protected server’s discovery response. */
  function isDiscoveryStatus(response: Response)
  {
    const url = response.url();
    return url.includes('/api/org/integrations/discovery?locator=');
  }

  /** Read the refusal from the response that corresponds to this click. */
  async function checkProtectedDiscovery()
  {
    const discovery = page.waitForResponse(isDiscoveryStatus);
    const check = page.getByRole('button', { name: 'Check status', exact: true });
    await check.click();
    const response = await discovery;
    assert.equal(response.status(), 200);
    const status = messageObjectSchema.parse(await response.json());
    const expected = { state: AdministrationExample.NeedsInput,
      reason: AdministrationExample.DiscoverySignIn };
    const statusCheck = expect(status);
    statusCheck.toMatchObject(expected);
  }
  await vi.waitFor(checkProtectedDiscovery, { timeout: reviewTimeoutMs });
  const signIn = page.getByText('The server requires sign-in', { exact: false });
  await signIn.waitFor();
  const inventory = page.getByRole('region', { name: 'Tool inventory' });
  assert.equal(await inventory.count(), 0);
  await returnToRegister(page);
}

/** Save a tool policy with the keyboard, then check the controls at both widths. */
async function editToolPolicy(page: Page, base: string)
{
  const toolsLoaded = page.waitForResponse(readsTools);
  await page.goto(`${base}/org/integrations/odoo/tools`);
  const loaded = await toolsLoaded;
  assert.equal(loaded.status(), 200);
  const title = page.getByRole('heading', { name: 'Tools & access' });
  await title.waitFor();
  const group = page.getByRole('group', { name: 'write' });
  const labels = group.locator('label');
  const choice = { hasText: 'Allow automatically' };
  const automatic = labels.filter(choice);
  await automatic.click();
  const saved = page.waitForResponse(savedTools);
  // Wait for Angular to enable the button before sending Enter.
  const save = page.getByRole('button', { name: 'Save mode for write', disabled: false });
  await save.press('Enter');
  const reply = await saved;
  assert.equal(reply.status(), 200);
  const receipt = page.getByText('Saved write: Allow automatically');
  await receipt.waitFor();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
    const controls = page.locator('.tool-policy label, .tool-policy button');
    await checkControlHeight(controls);
    await page.screenshot({ path: `/tmp/p3-1-tools-${width}.png`, fullPage: true });
  }
  await returnToRegister(page);
}

/** Check the spending editor through the same signed-in browser session. */
async function editSpending(page: Page)
{
  await page.setViewportSize(widePage);
  const models = page.getByRole('link', { name: 'Models & providers', exact: true });
  await models.click();
  const title = page.getByRole('heading', { name: 'Models & providers' });
  await title.waitFor();
  const monthly = page.locator('#monthly-ceiling');
  assert.equal(await monthly.count(), 0);
  await checkSpendingEditor(page, nats.store);
  await page.setViewportSize(widePage);
  await returnToRegister(page);
}

/** Wait until the element with this id has focus after Angular processes a key event. */
async function focused(page: Page, id: string): Promise<void>
{
  await page.waitForFunction(`document.activeElement?.id === ${JSON.stringify(id)}`,
    undefined, { timeout: 5_000 });
}

/** Verify tab navigation, focus order and touch targets without clicking a tool row. */
async function navigateRegister(page: Page)
{
  await page.setViewportSize(narrowPage);
  const allTab = page.getByRole('tab', { name: /^All/ });
  await allTab.focus();
  await allTab.press('End');
  await focused(page, 'integrations-tab-review');
  await page.waitForFunction(
    `document.getElementById('integrations-panel')?.getAttribute('aria-labelledby') === 'integrations-tab-review'`,
    undefined, { timeout: 5_000 });
  const pending = page.getByRole('tab', { name: /^Pending review/ });
  await pending.press('Home');
  await focused(page, 'integrations-tab-all');
  await allTab.press('ArrowRight');
  await focused(page, 'integrations-tab-attention');
  await allTab.click();
  // Wait until All owns the tab stop before checking where Tab moves the focus.
  await page.waitForFunction(
    `document.getElementById('integrations-tab-all')?.getAttribute('tabindex') === '0'`,
    undefined, { timeout: 5_000 });
  await allTab.press('Tab');
  await focused(page, 'integration-search');
  await page.keyboard.press('Tab');
  await focused(page, 'integrations-panel');
  const add = page.getByRole('link', { name: 'Add an integration' });
  assert.equal(await add.getAttribute('href'), '/org/integrations/new?source=catalogue');
  const buttons = page.locator('.register-row button');
  assert.equal(await buttons.count(), 0);
  const interactive = page.locator('button:visible, a:visible');

  /** Report which control was too small when the mobile layout fails. */
  async function targetSize(index: number)
  {
    const target = interactive.nth(index);
    const label = await target.textContent();
    const bounds = await target.boundingBox();
    return { text: label?.trim(), height: bounds?.height ?? 0 };
  }
  const sizes: ReturnType<typeof targetSize>[] = [];
  const count = await interactive.count();
  for (let index = 0; index < count; index++)
    sizes.push(targetSize(index));
  const targets = await Promise.all(sizes);

  /** Keep the names and measured heights of any inaccessible controls. */
  function tooSmall(target: Awaited<ReturnType<typeof targetSize>>)
  {
    return target.height < minimumTargetHeight;
  }
  const invalid = expect(targets.filter(tooSmall));
  invalid.toEqual([]);
}

/** Wait for both the accessible status and the message shown to a sighted reader. */
async function unavailableRegister(page: Page)
{
  const region = page.getByRole('status');
  const status = region.getByText('The organisation register is unavailable.');
  await status.waitFor();
  const failure = page.getByText("Couldn't load the integrations list.", { exact: true });
  await failure.waitFor();
}

/** Refuse an empty state when the database could not return a list. */
async function noEmptyList(page: Page)
{
  const noItems = page.getByText('No integrations yet');
  const zeroItems = page.getByText('0 integrations');
  assert.equal(await noItems.count(), 0);
  assert.equal(await zeroItems.count(), 0);
}

/** Keep the saved list visible during refresh and show a clear failure on the first visit. */
async function refreshDuringOutage(page: Page, context: BrowserContext, base: string)
{
  const held = await dbs.queue.connect();
  try {
    await held.query('BEGIN');
    await held.query('LOCK TABLE mcp_catalogue IN ACCESS EXCLUSIVE MODE');
    const refresh = page.locator('.page-actions .secondary');
    await refresh.focus();
    await refresh.click();
    const busy = page.getByRole('button', { name: 'Refreshing list…' });
    await busy.waitFor();
    await focused(page, 'refresh-integrations');
    assert.equal(await refresh.getAttribute('aria-disabled'), 'true');
    const loaded = page.getByText(/Showing what we loaded at 09:40/);
    await loaded.waitFor({ timeout: 5_000 });
    const rows = page.locator('.register-row');
    assert.equal(await rows.count(), 6);

    const firstRead = await context.newPage();
    const firstFailure = firstRead.waitForResponse(registerResponse);
    await firstRead.goto(`${base}/org/integrations`);
    const first = await firstFailure;
    assert.equal(first.status(), 503);
    await unavailableRegister(firstRead);
    const retryFailure = firstRead.waitForResponse(registerResponse);
    const retry = firstRead.getByRole('button', { name: 'Refresh list' });
    await retry.click();
    const refreshing = firstRead.getByText('Refreshing the integrations list…');
    await refreshing.waitFor();
    await noEmptyList(firstRead);
    const repeated = await retryFailure;
    assert.equal(repeated.status(), 503);
    await noEmptyList(firstRead);
    await firstRead.close();
  } finally {
    await held.query('ROLLBACK');
    held.release();
  }
}

/** Remove the administrator role and check that a refresh clears every saved row. */
async function revokeRegister(page: Page)
{
  const roleChanged = fixture(SharedEvent.MemberRoleChanged, 'member-alice', {
    memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Member, changedBy: 'amina',
  });
  await append(roleChanged);
  await runner.run(members);
  await authorisation.handler.handle(roleChanged, pgDb(dbs.queue));
  const refused = page.waitForResponse(registerResponse);
  const refresh = page.getByRole('button', { name: 'Refresh list' });
  await refresh.click();
  const response = await refused;
  assert.equal(response.status(), 403);
  const title = page.getByRole('heading', { name: 'You no longer have access to Integrations' });
  await title.waitFor();
  const instruction = page.getByText('Ask an Owner or Admin');
  const buttons = page.locator('.access-state button');
  const rows = page.locator('.register-row');
  assert.equal(await instruction.count(), 1);
  assert.equal(await buttons.count(), 0);
  assert.equal(await rows.count(), 0);
}

/** Withhold the register and stale results when OpenFGA cannot check the member. */
async function stopPermissions(context: BrowserContext, base: string)
{
  const page = await context.newPage();
  await fga.pause();
  try {
    const unavailable = page.waitForResponse(registerResponse);
    await page.goto(`${base}/org/integrations`);
    const response = await unavailable;
    assert.equal(response.status(), 503);
    await unavailableRegister(page);
    const rows = page.locator('.register-row');
    const loaded = page.getByText(/Showing what we loaded/);
    assert.equal(await rows.count(), 0);
    assert.equal(await loaded.count(), 0);
  } finally {
    await fga.resume();
    await page.close();
  }
}

/** Start the development proxy on an ephemeral port and collect both output streams. */
async function startWeb(target: string)
{
  const directory = await mkdtemp(join(tmpdir(), 'opencrane-org-browser-'));
  const proxy = join(directory, 'proxy.json');
  const backend = { target, changeOrigin: true, secure: false };
  const routes = { '/api': backend, '/auth': backend, '/ws': { ...backend, ws: true } };
  await writeFile(proxy, JSON.stringify(routes));

  const cli = resolve('node_modules/@angular/cli/bin/ng.js');
  const ephemeralPorts = resolve('apps/server/test/support/ephemeral-ports.ts');
  const args = ['--experimental-strip-types', '--import', ephemeralPorts, cli, 'serve',
    '--prebundle=false', '--host', '127.0.0.1', '--port', '0', '--proxy-config', proxy];
  const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
  const web = spawn(process.execPath, args, {
    cwd: resolve('apps/web'), stdio: ['ignore', 'pipe', 'pipe'], env,
  });
  let output = AdministrationExample.Empty;

  /** Include startup output in the assertion if Angular exits before becoming ready. */
  function record(chunk: Buffer)
  {
    output += chunk.toString();
  }
  web.stdout.on('data', record);
  web.stderr.on('data', record);
  const closed = Promise.withResolvers<void>();

  /** Signal that the CLI has stopped and its temporary directory can be removed. */
  function exited()
  {
    closed.resolve();
  }
  web.once('exit', exited);
  web.once('error', closed.reject);
  let base: string = AdministrationExample.Empty;

  /** Wait for the actual listening address and a successful HTTP reply. */
  async function ready()
  {
    assert.equal(web.exitCode, null, output);
    const plain = stripVTControlCharacters(output);
    const address = /Local:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(plain);
    base = address?.[1] ?? AdministrationExample.Empty;
    assert.notEqual(base, AdministrationExample.Empty, output);
    const response = await fetch(base);
    assert.equal(response.ok, true, output);
  }

  /** Stop the CLI if it has not responded to the normal shutdown signal. */
  function forceExit()
  {
    web.kill('SIGKILL');
  }

  /** Finish stopping the child process before removing the proxy configuration. */
  async function close()
  {
    web.kill('SIGTERM');
    const hardKill = setTimeout(forceExit, 5_000);
    await closed.promise;
    clearTimeout(hardKill);
    await rm(directory, { recursive: true, force: true });
  }

  /** Return the address found in the CLI output after the proxy accepts requests. */
  async function address()
  {
    await vi.waitFor(ready, { timeout: 60_000, interval: 200 });
    return base;
  }
  return { address, close };
}

/** Run the register, policy, spending and access changes through a single browser session. */
async function checkAdministration()
{
  const remote = await remoteFixture();
  const worker = installWorker(app, nats.store, AdministrationExample.Silo, remote.network);
  worker.start();
  await prepareReviewedOdooCatalogue();
  const target = await app.listen({ host: '127.0.0.1', port: 0 });
  const web = await startWeb(target);
  const originalRedirect = config.redirectUri;
  const browser = await chromium.launch({ headless: true });
  try {
    const base = await web.address();
    config.redirectUri = `${base}/auth/callback`;
    const context = await browser.newContext({ viewport: narrowPage });
    const member = {
      sub: 'oidc-alice', orgId: IntegrationExample.Organisation, roles: [], authTime: 0, exp: 2_000_000_000,
    };
    const value = encodeSession(config, member);
    await context.addCookies([{ name: config.cookieName, value, url: base }]);
    const page = await context.newPage();
    await openRegister(page, base);
    await discoverServer(page);
    remote.status(401);
    await discoverProtectedServer(page);
    await editToolPolicy(page, base);
    await editSpending(page);
    await navigateRegister(page);
    await refreshDuringOutage(page, context, base);
    await revokeRegister(page);
    await stopPermissions(context, base);
    await context.close();
  } finally {
    config.redirectUri = originalRedirect;
    await remote.close();
    await browser.close();
    await web.close();
  }
}
it('loads through the dev proxy and preserves the accessible refresh journey in Chromium',
  checkAdministration, browserTimeoutMs);
