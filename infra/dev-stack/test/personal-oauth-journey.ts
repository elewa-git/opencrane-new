/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Page, type Route } from 'playwright';
import { z } from 'zod';
import { myToolsSchema } from '@opencrane/protocol/personal-connections';
import { grantStream } from '@opencrane/authz/members';
import { loadAuthConfig } from '@opencrane/auth/config';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { history } from '@opencrane/event-store/event-history';
import { requireStageBStack } from '../stage-b-guard.ts';
import { completeProviderSignIn, testUsers } from '../browser-signin.ts';
import { postJourneyCommand } from '../browser-api.ts';

const root = new URL('../../../', import.meta.url).pathname.slice(0, -1);
const id = process.env['DEV_STACK_ID'];
const directory = await requireStageBStack(id, process.env['STAGE_B_CLAIMED_ID'] ?? '',
  homedir(), root);
const { readEnv, authEnv } = await import('../config.ts');
const settings = await readEnv('settings');
const origin = settings['ORIGIN']!;
const config = loadAuthConfig(await authEnv());
const output = 'docs/process/work-oauth-50-s2/fix3';
await mkdir(output, { recursive: true });
const providerSchema = z.object({ origin: z.url(), issuer: z.url(), clientId: z.string(),
  publicKey: z.string() });
const provider = providerSchema.parse(JSON.parse(await readFile(
  `${directory}/oauth-provider.json`, 'utf8')));
const events = await connectEventStore(await readEnv('command'));
const browser = await chromium.launch({ headless: true });
const users = await testUsers();
const locator = 'https://mcp.example.test/';
const steps: string[] = [];
const connectedPages: { page: Page; width: number }[] = [];
let serverId = '';

async function signIn(role: 'owner' | 'member', width: number) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  await page.goto(origin);
  await page.getByRole('button', { name: 'Continue with single sign-on', exact: true }).click();
  const user = users[role];
  const password = await readFile(user.passwordFile, 'utf8');
  await completeProviderSignIn(page, user.login, password, origin, config.issuerUrl);
  if (role === 'member') {
    const composer = page.getByRole('textbox', { name: 'Message your agent', exact: true });
    await composer.waitFor();
  }
  return page;
}
async function screenshot(page: Page, name: string, width: number) {
  await page.evaluate('document.fonts.ready');
  assert(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'),
    'The page fits the viewport');
  const addresses = page.getByText(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu);
  await page.screenshot({ path: `${output}/${name}-${width}.png`, fullPage: true,
    mask: [addresses] });
}
async function setupTools(page: Page) {
  const registration = await postJourneyCommand(page, origin, '/api/org/integrations', { locator });
  assert.equal(registration.status(), 202, 'The local server registers');
  const reference = z.object({ serverId: z.string() }).parse(await registration.json());
  serverId = reference.serverId;
  await waitForCatalogueCheck();
  let policy = await readToolPolicy(events.store, 'dev', serverId);
  const deadline = Date.now() + 30_000;
  while (!policy.catalogue) {
    assert(Date.now() < deadline, 'Discovery completes');
    await delay(200);
    policy = await readToolPolicy(events.store, 'dev', serverId);
  }
  const tools = [];
  const toolScopes: Record<string, string[]> = {};
  assert(policy.catalogue?.tools, 'Discovery supplies the full definitions for review');
  for (const tool of policy.catalogue.tools) {
    const mode = tool.name === 'change_delivery_slot' ? 'block' : 'allow';
    tools.push({ name: tool.name, revision: tool.revision, reviewDigest: toolReviewDigest(tool), mode });
    toolScopes[tool.name] = [mode === 'block' ? 'records.write' : 'records.read'];
  }
  const review = { commandId: randomUUID(), expectedSequence: policy.sequence,
    policyRevision: policy.policyRevision,
    catalogueDigest: policy.catalogue.schemaDigest, connectionId: policy.connectionId,
    accountMode: 'personal', identityTool: 'who_am_i', tools };
  const reviewReply = await postJourneyCommand(page, origin,
    `/api/org/integrations/${serverId}/review`, review);
  assert.equal(reviewReply.status(), 200, await reviewReply.text());
  policy = await readToolPolicy(events.store, 'dev', serverId);
  const publication = { commandId: randomUUID(), expectedSequence: policy.sequence,
    reviewRevision: policy.reviewRevision };
  const published = await postJourneyCommand(page, origin,
    `/api/org/integrations/${serverId}/publication`, publication);
  assert.equal(published.status(), 200, await published.text());
  await waitForPublication();
  policy = await readToolPolicy(events.store, 'dev', serverId);
  const configuration = { serverId, connectionId: policy.connectionId,
    policyRevision: policy.policyRevision, endpointDigest: sha256HexOfJson(locator),
    issuer: provider.issuer, consentEndpoint: `${provider.issuer}authorize`,
    tokenEndpoint: `${provider.issuer}token`, clientId: provider.clientId,
    redirectUri: `${origin}/api/my/tools/oauth/callback`, protocolScopes: ['openid'], toolScopes,
    identityVerification: { algorithm: 'RS256', publicKey: provider.publicKey } };
  await writeFile(`${directory}/models/oauth.json`, JSON.stringify({ [serverId]: configuration }),
    { mode: 0o600 });
}
async function waitForCatalogueCheck() {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    const rows = await history(events.store, `mcp-${serverId}`, 'dev', deadline);
    let unchanged = false;
    for (const row of rows) {
      if (row.event.type === 'mcp.catalogue_checked') {
        const check = row.event.data;
        assert(check !== null && typeof check === 'object' && 'outcome' in check);
        unchanged = check['outcome'] === 'unchanged';
      }
    }
    if (unchanged)
      return;
    await delay(200);
  }
  assert.fail('The models process checks the local catalogue before review');
}
async function waitForPublication() {
  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    const policy = await readToolPolicy(events.store, 'dev', serverId, deadline);
    if (policy.published) return;
    await delay(200);
  }
  assert.fail('The gateway confirms publication before the member connects');
}
async function forwardProvider(route: Route) {
  const request = route.request();
  const url = new URL(request.url());
  assert.equal(url.origin, provider.issuer.slice(0, -1));
  const response = await fetch(`${provider.origin}${url.pathname}${url.search}`, {
    method: request.method(), body: request.postData(), redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
  const headers = Object.fromEntries(response.headers);
  const body = await response.text();
  await route.fulfill({ status: response.status, headers, body });
}
async function refuseConsentStart(route: Route) {
  const invalidCommand = { profileId: '', changeRef: randomUUID() };
  const override = { postData: JSON.stringify(invalidCommand) };
  await route.continue(override);
}
async function checkRefusedStart(page: Page, width: number) {
  const consentRoute = '**/api/my/tools/*/oauth/consent';
  const routeOptions = { times: 1 };
  await page.route(consentRoute, refuseConsentStart, routeOptions);
  function isConsentResponse(response: import('playwright').Response) {
    const url = response.url();
    return url.endsWith('/oauth/consent');
  }
  const pendingResponse = page.waitForResponse(isConsentResponse);
  const review = page.getByRole('button', { name: 'Review sign-in permissions', exact: true });
  await review.click();
  const response = await pendingResponse;
  assert.equal(response.status(), 400, 'The real server refuses the malformed start');
  const refusal = page.getByText('Sign-in was refused. Review the permissions to try again.',
    { exact: true });
  await refusal.waitFor();
  await screenshot(page, 'refused-start', width);
  steps.push(`${width}px: the server refused the first start and My tools offered another attempt.`);
}
async function openConsent(page: Page) {
  await page.goto(`${origin}/account/tools?serverId=${serverId}`);
  const review = page.getByRole('button', { name: 'Review sign-in permissions', exact: true });
  const open = page.getByRole('button', { name: 'Connect an account or choose a key', exact: true });
  const availableControls = review.or(open);
  const firstControl = availableControls.first();
  await firstControl.waitFor();
  if (!await review.isVisible()) {
    await open.click();
  }
  return review;
}
async function connect(page: Page, width: number) {
  await page.context().route('https://mcp.example.test/**', forwardProvider);
  const review = await openConsent(page);
  await checkRefusedStart(page, width);
  await review.click();
  await page.getByText('records.read', { exact: true }).waitFor();
  assert.equal(await page.getByText('records.write', { exact: true }).count(), 0);
  await screenshot(page, 'scopes', width);
  const providerLink = page.getByRole('link', { name: 'Continue to sign-in', exact: true });
  const originalLink = await providerLink.getAttribute('href');
  await page.reload();
  await page.getByText('records.read', { exact: true }).waitFor();
  const restoredLink = await providerLink.getAttribute('href');
  assert.equal(restoredLink, originalLink, 'Reload keeps the original consent link');
  await screenshot(page, 'reloaded-scopes', width);
  await page.getByRole('link', { name: 'Continue to sign-in', exact: true }).click();
  await page.getByRole('heading', { name: 'Local tool account', exact: true }).waitFor();
  await screenshot(page, 'provider', width);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByText('Consent cancelled. Nothing was connected.', { exact: true }).waitFor();
  await screenshot(page, 'cancelled', width);
  await page.getByRole('button', { name: 'Review sign-in permissions', exact: true }).click();
  await page.getByRole('link', { name: 'Continue to sign-in', exact: true }).click();
  await page.getByRole('button', { name: 'Allow access', exact: true }).click();
  await page.getByText('Connected. Return to chat and send your request.', { exact: true }).waitFor();
  await page.getByText('Connected', { exact: true }).waitFor();
  await screenshot(page, 'connected', width);
  await page.reload();
  await page.getByText('Connected', { exact: true }).waitFor();
  const summary = `${width}px: reviewed scopes, reloaded before sign-in, ` +
    'refused provider consent once, allowed consent, saw Connected, reloaded.';
  steps.push(summary);
}
async function sendToolRequest(page: Page) {
  await page.goto(`${origin}/workspace`);
  const composer = page.getByRole('textbox', { name: 'Message your agent', exact: true });
  await composer.waitFor();
  await page.keyboard.press('Control+n');
  await page.getByText('Draft', { exact: true }).waitFor();
  await composer.fill('STAGE_B_READ Please read the local test quote DEMO-001.');
  await composer.press('Enter');
}
async function chat(page: Page, width: number, capture = 'chat-tool') {
  await sendToolRequest(page);
  const answer = page.getByRole('article', { name: 'Agent reply', exact: true }).last();
  await answer.getByText(/Quote DEMO-001: 12500 euro cents.*Acted as local-account/u)
    .waitFor({ timeout: 120_000 });
  await page.locator('oc-chat-composer')
    .getByRole('button', { name: 'Send message', exact: true }).waitFor();
  const missingAccount = page.locator('oc-personal-connection-notice a');
  assert.equal(await missingAccount.count(), 0, 'Successful renewal needs no missing-key notice');
  await screenshot(page, capture, width);
  steps.push(`${width}px: sent a chat request and received the local tool's quote.`);
}
async function providerControl(expiresIn: number, refuseRefresh: boolean, refreshable = true) {
  const reply = await fetch(`${provider.origin}/controls`, { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn, refuseRefresh, refreshable }) });
  assert.equal(reply.status, 200, 'The local provider accepts its expiry and refusal settings');
}
async function providerRefreshes() {
  const reply = await fetch(`${provider.origin}/controls`);
  const schema = z.object({ refreshes: z.int().nonnegative() });
  const status = schema.parse(await reply.json());
  return status.refreshes;
}
async function waitForExpiry(page: Page, renewable = true) {
  const contextReply = await page.request.get(`${origin}/api/chat`);
  const context = z.object({ memberId: z.string() }).parse(await contextReply.json());
  const selectionSubject = `connection-selection-${context.memberId}-${serverId}`;
  const choices = await history(events.store, selectionSubject, 'dev', performance.now() + 10_000);
  const selection = foldConnectionSelection(choices).selected;
  assert(selection?.action === 'select', 'The member selected their OAuth account');
  const subject = `connection-${context.memberId}-${serverId}-${selection.profileId}`;
  const rows = await history(events.store, subject, 'dev', performance.now() + 10_000);
  const activation = foldConnection(rows).data?.activation;
  assert(activation?.reason === 'oauth_confirmed', 'Consent saved an OAuth account');
  const remaining = activation.account.expiresAt - Date.now();
  assert(remaining < 150_000, 'The local provider issued a short-lived token');
  await delay(Math.max(0, remaining + 100));
  assert(Date.now() >= activation.account.expiresAt, 'The saved access token has expired');
  const toolsReply = await page.request.get(`${origin}/api/my/tools`);
  const tools = myToolsSchema.parse(await toolsReply.json());
  function currentServer(row: (typeof tools.rows)[number]) {
    return row.serverId === serverId;
  }
  const row = tools.rows.find(currentServer);
  assert(row, 'My tools lists the installed server');
  if (renewable) {
    assert(row.connected, 'Expected renewal keeps the account Connected');
  } else {
    assert.equal(row.status, 'needs_account', 'An access-only account needs new consent');
    assert.equal(row.reconnect, true, 'An expired access-only account offers Reconnect');
    assert(!row.connected, 'An expired access-only account is no longer Connected');
  }
}
async function refusedRefresh(page: Page, width: number) {
  await providerControl(3600, true);
  const previous = await providerRefreshes();
  await sendToolRequest(page);
  const deadline = Date.now() + 30_000;
  while (await providerRefreshes() === previous) {
    assert(Date.now() < deadline, 'The chat turn reaches the refused refresh');
    await delay(200);
  }
  await page.goto(`${origin}/account/tools`);
  await page.getByText('Needs your attention', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Reconnect', exact: true }).waitFor();
  await screenshot(page, 'needs-attention', width);
  steps.push(`${width}px: refused refresh in chat; My tools showed Needs your attention and Reconnect.`);
}
async function reconnect(page: Page, width: number) {
  await providerControl(3600, false);
  await page.getByRole('button', { name: 'Reconnect', exact: true }).click();
  await page.getByRole('button', { name: 'Review sign-in permissions', exact: true }).click();
  await page.getByText('records.read', { exact: true }).waitFor();
  await screenshot(page, 'reconnect-scopes', width);
  await page.getByRole('link', { name: 'Continue to sign-in', exact: true }).click();
  await page.getByRole('button', { name: 'Allow access', exact: true }).click();
  await page.getByText('Connected. Return to chat and send your request.', { exact: true }).waitFor();
  await page.getByText('Connected', { exact: true }).waitFor();
  await screenshot(page, 'reconnected', width);
  await chat(page, width, 'chat-after-reconnect');
  steps.push(`${width}px: Reconnect reviewed permissions, repeated consent and restored tool use in chat.`);
}
async function accessOnlyAccount(page: Page, width: number) {
  await providerControl(15, false, false);
  const review = await openConsent(page);
  await review.click();
  const providerLink = page.getByRole('link', { name: 'Continue to sign-in', exact: true });
  await providerLink.click();
  const allow = page.getByRole('button', { name: 'Allow access', exact: true });
  await allow.click();
  const connected = page.getByText('Connected', { exact: true });
  await connected.waitFor();
  await screenshot(page, 'access-only-connected', width);
  const previous = await providerRefreshes();
  await waitForExpiry(page, false);
  await page.goto(`${origin}/account/tools`);
  const attention = page.getByText('Needs your attention', { exact: true });
  const reconnectButton = page.getByRole('button', { name: 'Reconnect', exact: true });
  await attention.waitFor();
  await reconnectButton.waitFor();
  assert.equal(await providerRefreshes(), previous, 'Status reads do not try an absent refresh token');
  await screenshot(page, 'access-only-expired', width);
  steps.push(`${width}px: access-only consent was Connected, then offered Reconnect after expiry.`);
  await reconnect(page, width);
}
async function checkReplay() {
  const execute = promisify(execFile);
  const environment = { ...process.env, ...await readEnv('projection') };
  const replayArguments = ['run', 'replay', '--', 'mcp-catalogue', '--verify'];
  const replayOptions = { cwd: root, env: environment };
  await execute('npm', replayArguments, replayOptions);
  for (const { page, width } of connectedPages) {
    await page.goto(`${origin}/account/tools?serverId=${serverId}`);
    await page.getByText('Connected', { exact: true }).waitFor();
    await screenshot(page, 'replayed-connection', width);
    steps.push(`${width}px: the connection stayed Connected after catalogue replay.`);
  }
}
async function writeJourneyResult(verdict: 'PASS' | 'FAIL') {
  const result = { verdict, steps };
  const contents = JSON.stringify(result, null, 2);
  await writeFile(`${output}/results.json`, contents);
}
try {
  const owner = await signIn('owner', 1280);
  await setupTools(owner);
  // Add grants through the normal admin API after the member's assistant has been created.
  for (const width of [1280, 390]) {
    const page = await signIn('member', width);
    const contextReply = await page.request.get(`${origin}/api/chat`);
    const context = z.object({ assistantId: z.string(), memberId: z.string().optional() })
      .parse(await contextReply.json());
    const memberId = context.memberId;
    assert(memberId, 'The signed-in member exists');
    for (const [granteeKind, granteeId] of [['member', memberId],
      ['assistant', context.assistantId]]) {
      const subject = grantStream('mcp_server', serverId);
      const command = { action: 'grant', granteeKind, granteeId,
        commandId: randomUUID(), expectedSequence: await events.store.head(subject) };
      const response = await postJourneyCommand(owner, origin,
        `/api/org/integrations/${serverId}/access/changes`, command);
      assert.equal(response.status(), 200, await response.text());
    }
    try {
      await providerControl(15, false);
      await connect(page, width);
      await waitForExpiry(page);
      await providerControl(120, false);
      const previous = await providerRefreshes();
      await chat(page, width, 'chat-after-expiry');
      assert(await providerRefreshes() > previous, 'An expired access token refreshed');
      steps.push(`${width}px: waited for real token expiry; chat refreshed and returned the tool result.`);
      await waitForExpiry(page);
      await refusedRefresh(page, width);
      await reconnect(page, width);
      await accessOnlyAccount(page, width);
      const connectedPage = { page, width };
      connectedPages.push(connectedPage);
      console.log(`PASS personal OAuth consent and chat at ${width}px`);
    } catch (error) {
      await screenshot(page, 'failed', width);
      throw error;
    }
  }
  await checkReplay();
  await writeJourneyResult('PASS');
  console.log('PASS personal OAuth refresh and reconnect at 1280px and 390px');
} catch (error) {
  await writeJourneyResult('FAIL');
  throw error;
} finally {
  await browser.close();
  await events.close();
}
