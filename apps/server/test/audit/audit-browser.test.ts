/** @file Exercise the real history screens at desktop and phone widths with a keyboard. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { chromium, type Page, type Route } from 'playwright';
import { assert, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga, until } from '@opencrane/authz-fixture';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { createLogger } from '@opencrane/observability';
import { auditTrail } from '@opencrane/projections-audit-history';
import { members } from '@opencrane/projections-people-members';
import { connectMemberFeed, pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../src/server.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

// Keep these examples independent of the event definitions and response validators.
const savedAction = {
  invited: 'member.invited',
  joined: 'member.joined',
  membershipUpdated: 'member.role_changed',
  createdAssistant: 'assistant.created',
  createdConversation: 'conversation.created',
  allowedModel: 'decision.recorded',
  decidedApproval: 'approval.decided',
  publishedServer: 'mcp.server_published',
} as const;
const authoritative = 'authoritative';
const recorded = 'recorded';
const roleChange = 'role_change';
const notRecorded = 'not_recorded';
const owner = 'owner';
const human = 'human';
const personal = 'personal';
const agentSession = 'agent_session';
const model = 'model';
const allow = 'allow';
const modelAllowed = 'model_allowed';
const approved = 'approved';
const privateReviewCanary = 'private-review-canary';
const conversationStream = 'conversation-conversation';
const accessEvents = new Set<string>([
  savedAction.joined, savedAction.createdAssistant, savedAction.createdConversation,
]);

const jsonMedia = 'application/json';
const historyPath = '**/api/**/history*';
const emptyResult = 'No entries match missing-reference.';
const desktopWidth = 1280;
const phoneWidth = 390;
const viewportHeight = 900;
const minimumControlHeight = 44;
const webStartupMs = 60_000;
const webPollMs = 200;
const shutdownMs = 5_000;
const browserTestMs = 180_000;
const actionHistory = 'action';
const changeHistory = 'change';
const screens = [
  { view: actionHistory, path: '/history/conversation' },
  { view: changeHistory, path: '/org/history' },
] as const;

type HistoryScreen = typeof screens[number];
type HistoryStore = Awaited<ReturnType<typeof natsFixture>>['store'];

/** Check the real browser focus after a keyboard action. */
function isFocused(element: Element): boolean
{
  return element === document.activeElement;
}

/** Present two pages to check that paging preserves both the label and keyboard position. */
function pagedHistory()
{
  const now = new Date();
  const recordedAt = now.toISOString();
  const memberRecord = {
    eventId: 'member-event', type: savedAction.membershipUpdated, position: 42,
    source: authoritative, status: recorded, recordedAt, operation: roleChange,
  };
  const publicationRecord = {
    eventId: 'publication-event', type: savedAction.publishedServer,
    position: 21, source: authoritative, status: recorded, recordedAt,
  };
  const firstPage = {
    rows: [{
      id: 'member-change', decision: notRecorded, outcome: recorded, records: [memberRecord],
    }],
    nextBefore: 42,
  };
  const olderPage = {
    rows: [{
      id: 'publication-change', decision: notRecorded, outcome: recorded, records: [publicationRecord],
    }],
  };

  async function servePagedHistory(route: Route): Promise<void>
  {
    const request = route.request();
    const requestUrl = new URL(request.url());
    const body = requestUrl.searchParams.has('before') ? olderPage : firstPage;
    await route.fulfill({ status: 200, contentType: jsonMedia, body: JSON.stringify(body) });
  }

  return servePagedHistory;
}

async function checkOlderHistory(page: Page, base: string): Promise<void>
{
  const servePagedHistory = pagedHistory();
  await page.route('**/api/org/history?*', servePagedHistory);
  try {
    await page.goto(`${base}/org/history`);
    const memberEntry = page.getByRole('button', { name: /Member role changed/u });
    await memberEntry.waitFor();
    await memberEntry.focus();
    await page.keyboard.press('Tab');
    const older = page.getByRole('button', { name: 'Older history', exact: true });
    assert.isTrue(await older.evaluate(isFocused));
    await page.keyboard.press('Enter');
    const publication = page.getByRole('button', { name: /Organisation change/u });
    await publication.waitFor();
    const title = publication.locator('strong');
    const visibleTitle = await title.innerText();
    const normalTitle = visibleTitle.replace(/\s+/gu, ' ');
    assert.strictEqual(normalTitle.trim(), '• Organisation change');
    const summary = publication.locator('small');
    const visibleSummary = await summary.innerText();
    const normalSummary = visibleSummary.replace(/\s+/gu, ' ');
    assert.strictEqual(normalSummary.trim(), 'Decision: Not recorded · Observation: Change recorded');
    await page.keyboard.press('Shift+Tab');
    assert.isTrue(await publication.evaluate(isFocused));
    await page.keyboard.press('Enter');
    const detail = page.getByRole('dialog');
    const heading = detail.getByRole('heading', { name: 'Organisation change' });
    await heading.waitFor();
  } finally {
    await page.unrouteAll();
  }
}

/** Append checked examples and grant access only from the membership and conversation events. */
async function prepareHistory(store: HistoryStore, db: ReturnType<typeof pgDb>,
  auth: ReturnType<typeof memberAuthorisation>, issuer: string): Promise<void>
{
  const logger = createLogger('audit-browser', { level: 'silent' });
  const runner = new ProjectionRunner(db, store, logger);
  await runner.initialise(members);
  await runner.initialise(auditTrail);

  async function append(subject: string, type: string, data: EventPayload)
  {
    const record = envelope('test', subject, type, data);
    const principal = { id: 'oidc-alice', kind: human } as const;
    const event = type === savedAction.joined ? { ...record, principal } : record;
    const rows = await history(store, subject, 'test');
    const expectedSequence = rows.at(-1)?.sequence ?? 0;
    const appended = await store.append({ event, expectedSequence });
    assert.strictEqual(appended.status, 'appended');
    if (accessEvents.has(type))
      await auth.handler.handle(event, db);
  }

  const invitation = {
    memberId: 'alice', email: 'alice@example.test', role: owner, invitationId: 'invite',
  };
  await append('member-alice', savedAction.invited, {
    ...invitation, invitedBy: 'installation', invitedIdentity: { issuer, sub: 'oidc-alice' },
    expiresAt: '2026-10-04T00:00:00Z',
  });
  await append('member-alice', savedAction.joined, { ...invitation, displayName: 'Alice' });
  await append('assistant-assistant', savedAction.createdAssistant, {
    assistantId: 'assistant', ownerId: 'alice', kind: personal,
  });
  await append(conversationStream, savedAction.createdConversation, {
    conversationId: 'conversation', assistantId: 'assistant', createdBy: 'alice', mode: agentSession,
  });
  await append('decision-request', savedAction.allowedModel, {
    requestId: 'request', permitId: 'permit', requesterId: 'alice', conversationId: 'conversation',
    turnId: 'turn', route: model, outcome: allow, reason: modelAllowed, contextDigest: 'a'.repeat(64),
  });
  await append('approval-private', savedAction.decidedApproval, {
    approvalId: 'private', decision: approved, decidedBy: 'alice', reason: privateReviewCanary,
  });
  await runner.run(members);
  await runner.run(auditTrail);

  async function canReadHistory()
  {
    const access = await auth.conversation('alice', 'conversation', 'read');
    return access.allowed;
  }
  await until(canReadHistory);
}

/** Start the real Angular dev server on an ephemeral port, proxying only the fixture's API. */
function serveWeb(proxy: string)
{
  const argumentsForWeb = [
    '--experimental-strip-types', '--import', resolve('apps/server/test/support/ephemeral-ports.ts'),
    resolve('node_modules/@angular/cli/bin/ng.js'), 'serve', '--prebundle=false', '--host',
    '127.0.0.1', '--port', '0', '--proxy-config', proxy,
  ];
  const web = spawn(process.execPath, argumentsForWeb, {
    cwd: resolve('apps/web'), env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  function capture(chunk: Buffer)
  {
    output += chunk.toString();
  }
  web.stdout.on('data', capture);
  web.stderr.on('data', capture);
  async function waitForExit(): Promise<void>
  {
    await once(web, 'exit');
  }
  const exited = waitForExit();

  async function checkAddress()
  {
    assert.isNull(web.exitCode, output);
    const address = /Local:\s+(http:\/\/127\.0\.0\.1:\d+)/u.exec(stripVTControlCharacters(output));
    const base = address?.[1];
    assert.isOk(base, output);
    const response = await fetch(base);
    assert.isTrue(response.ok);
    return base;
  }

  function forceStop()
  {
    web.kill('SIGKILL');
  }

  async function stop()
  {
    web.kill('SIGTERM');
    const kill = setTimeout(forceStop, shutdownMs);
    await exited;
    clearTimeout(kill);
  }

  return { checkAddress, stop };
}

/** Refuse any attempt to rebuild audit history by reading an entire conversation. */
function guardReads(store: HistoryStore)
{
  const readStream = store.readStream.bind(store);
  type StreamArguments = Parameters<typeof store.readStream>;
  async function* readAuditStream(...streamArguments: StreamArguments)
  {
    const [subject, fromSequence, deadline] = streamArguments;
    if (subject === conversationStream)
      throw new Error('Audit history must not read the conversation event stream');
    yield* readStream(subject, fromSequence, deadline);
  }

  const eventReads = vi.spyOn(store, 'readStream');
  eventReads.mockImplementation(readAuditStream);
  return eventReads;
}

async function captureScreen(page: Page, screen: HistoryScreen, label: string, width: number)
{
  const path = `/tmp/p3-19-${screen.view}-${label}-${width}.png`;
  await page.screenshot({ path, fullPage: true });
}

async function checkLoading(page: Page, screen: HistoryScreen, url: string, width: number)
{
  const held = Promise.withResolvers<void>();
  async function waitForCapture(route: Route)
  {
    await held.promise;
    await route.continue();
  }
  await page.route(historyPath, waitForCapture);
  try {
    await page.goto(url);
    const loading = page.getByText('Loading history…');
    await loading.waitFor();
    await captureScreen(page, screen, 'loading', width);
  } finally {
    held.resolve();
    await page.unrouteAll({ behavior: 'wait' });
  }
}

async function checkPrivacy(page: Page)
{
  const body = page.locator('body');
  assert.notInclude(await body.innerText(), 'canary');
}

async function checkLayout(page: Page)
{
  function fitsViewport(): boolean
  {
    return document.documentElement.scrollWidth <= window.innerWidth;
  }
  assert.isTrue(await page.evaluate(fitsViewport));
  const controls = page.locator('oc-audit button, oc-audit input, oc-audit select');
  const count = await controls.count();
  for (let index = 0; index < count; index++)
  {
    const control = controls.nth(index);
    const box = await control.boundingBox();
    assert.isNotNull(box);
    assert.isAtLeast(box.height, minimumControlHeight);
  }
}

async function checkEmpty(page: Page, screen: HistoryScreen, width: number)
{
  const reference = page.getByRole('searchbox', { name: 'Safe reference' });
  await reference.fill('missing-reference');
  const search = page.getByRole('button', { name: 'Search' });
  await search.focus();
  await page.keyboard.press('Enter');
  const message = page.getByText(emptyResult, { exact: true });
  await message.waitFor();
  await captureScreen(page, screen, 'empty', width);
}

async function refuseHistory(route: Route)
{
  await route.fulfill({
    status: 503, contentType: jsonMedia, body: '{"error":"private-error-canary"}',
  });
}

async function checkUnavailable(page: Page, screen: HistoryScreen, url: string, width: number)
{
  await page.route(historyPath, refuseHistory);
  try {
    if (screen.view === changeHistory)
    {
      const search = page.getByRole('button', { name: 'Search' });
      await search.press('Enter');
    }
    else
      await page.goto(url);
    const unavailable = page.getByText('History unavailable.', { exact: false });
    await unavailable.waitFor();
    await checkPrivacy(page);
    const empty = page.getByText(emptyResult, { exact: true });
    assert.strictEqual(await empty.count(), 0);
    await captureScreen(page, screen, 'unavailable', width);
  } finally {
    await page.unrouteAll();
  }
}

async function checkHistory(page: Page, base: string)
{
  for (const screen of screens)
  {
    const url = base + screen.path;
    for (const width of [desktopWidth, phoneWidth])
    {
      await page.setViewportSize({ width, height: viewportHeight });
      await checkLoading(page, screen, url, width);
      const observation = page.getByText('Observation: Outcome unknown', { exact: false });
      await observation.waitFor();
      await checkPrivacy(page);
      await checkLayout(page);
      await captureScreen(page, screen, 'unknown', width);
      if (screen.view === changeHistory)
        await checkEmpty(page, screen, width);
      await checkUnavailable(page, screen, url, width);
    }
  }
  await checkOlderHistory(page, base);
}

async function checkBrowser()
{
  const fga = await openfga();
  const dbs = await databases();
  const nats = await natsFixture();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding);
  const db = pgDb(dbs.queue);
  const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
  await prepareHistory(nats.store, db, auth, config.issuerUrl);
  const feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const audit = { silo: 'test', store: nats.store, db, feed, binding };
  const app = buildServer(config, { audit });
  const target = await app.listen({ host: '127.0.0.1', port: 0 });
  const directory = await mkdtemp(`${tmpdir()}/audit-browser-`);
  const proxy = `${directory}/proxy.json`;
  const routes = { '/api': { target, changeOrigin: true, secure: false } };
  await writeFile(proxy, JSON.stringify(routes));
  const web = serveWeb(proxy);
  const browser = await chromium.launch({ headless: true });
  try {
    const base = await vi.waitFor(web.checkAddress, { timeout: webStartupMs, interval: webPollMs });
    const context = await browser.newContext();
    const value = encodeSession(config, {
      sub: 'oidc-alice', orgId: 'org-acme', roles: [], authTime: 0, exp: 2_000_000_000,
    });
    await context.addCookies([{ name: config.cookieName, value, url: base }]);
    const page = await context.newPage();
    const eventReads = guardReads(nats.store);
    try {
      await checkHistory(page, base);
    } finally {
      eventReads.mockRestore();
    }
    await context.close();
  } finally {
    await browser.close();
    await web.stop();
    await app.close();
    await feed.close();
    await nats.close();
    await dbs.close();
    await fga.close();
    await rm(directory, { recursive: true, force: true });
  }
}

it('shows action and change history states at 1280 and 390px with keyboard filters',
  checkBrowser, browserTestMs);
