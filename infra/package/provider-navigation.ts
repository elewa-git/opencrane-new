import assert from 'node:assert/strict';
import type { APIResponse, Browser, BrowserContext, CDPSession, Page, Request, Response }
  from 'playwright';
import {
  invitationJoinReceiptSchema, InvitationJoinStatus,
} from '@opencrane/protocol-people-members';
import { inspectDirectJourneyReplies } from '../dev-stack/browser-api.ts';
import { ReplyCoverage, ReplyCoverageFailure, type ExpectedBrowserReplies,
  type ReplyOperation } from './provider-reply-coverage.ts';

type HttpReply = { url: string; status: number };

type RequestStarted = {
  requestId: string;
  request: { method: string; url: string };
  redirectResponse?: HttpReply;
};

type ApiRequest = {
  method: string;
  completion: PromiseWithResolvers<void>;
  body?: PromiseWithResolvers<string>;
};

type WatchedRoutes = {
  apiRoot: string;
  joinUrl: string;
};

type WatchedPage = {
  routes: WatchedRoutes;
  session: CDPSession;
  closed: boolean;
  pending: Map<string, ApiRequest>;
  pageRequests: Map<Request, PromiseWithResolvers<void>>;
  coverage: ReplyCoverage;
  joinReceipt?: ReturnType<typeof invitationJoinReceiptSchema.parse>;
};

const watchedPages = new WeakMap<Page, WatchedPage>();
const invitationJoinPath = '/members/join';

export type ShutdownStep = 'draining the collector' | 'closing pages' | 'closing the context'
  | 'closing the browser';

type ShutdownFailure = (step: ShutdownStep, error: unknown) => Promise<void>;

export async function runShutdownStep(step: ShutdownStep, action: () => Promise<void>,
  recordFailure?: ShutdownFailure): Promise<void> {
  try {
    await action();
  } catch (error) {
    try {
      await recordFailure?.(step, error);
    } catch {
      console.error('Could not write the private browser shutdown log.');
    }
    throw error;
  }
}

function responseName(response: HttpReply, method: string): string {
  const url = URL.parse(response.url);
  const approvalsPath = /^\/api\/conversations\/[^/]+\/approvals$/u;
  if (method === 'GET' && url && approvalsPath.test(url.pathname)) {
    return 'the chat approvals GET response';
  }
  return 'an API response';
}

export class BrowserReplyFailure extends Error {
  constructor(response: HttpReply, method: string, cause: unknown) {
    const target = responseName(response, method);
    super(`Chromium could not read the body of ${target} (HTTP ${response.status}).`, { cause });
  }
}

/** Check disclosure before the caller uses an inspected reply body. */
async function inspectResponseBody(method: string, response: HttpReply, body: Promise<string>,
  inspect: (body: string) => void): Promise<string> {
  let content: string;
  try {
    content = await body;
  } catch (cause) {
    throw new BrowserReplyFailure(response, method, cause);
  }
  inspect(content);
  return content;
}

async function readBody(session: CDPSession, requestId: string): Promise<string> {
  const reply = await session.send('Network.getResponseBody', { requestId });
  if (reply.base64Encoded) {
    return Buffer.from(reply.body, 'base64').toString('utf8');
  }
  return reply.body;
}

function stopRequest(request: ApiRequest, cause: Error): void {
  request.body?.reject(cause);
  request.completion.resolve();
}

function trackInspection(replies: Promise<void>[], inspection: Promise<void>): void {
  void Promise.allSettled([inspection]);
  replies.push(inspection);
}

/** Include the exact invitation endpoint alongside the API, all on the package's origin. */
function watchesReply(routes: WatchedRoutes, url: string): boolean {
  return url.startsWith(routes.apiRoot) || url === routes.joinUrl;
}

/** Count delivered replies independently of the Chromium session that reads their bodies. */
function trackPageRequests(page: Page, routes: WatchedRoutes, coverage: ReplyCoverage,
  replies: Promise<void>[]): WatchedPage['pageRequests'] {
  const pending = new Map<Request, PromiseWithResolvers<void>>();
  /** Wait for every matching request to finish before a scripted navigation. */
  function started(request: Request): void {
    if (watchesReply(routes, request.url())) {
      pending.set(request, Promise.withResolvers<void>());
    }
  }
  function finished(request: Request): void {
    const completion = pending.get(request);
    pending.delete(request);
    completion?.resolve();
  }
  /** Require the Chromium collector to inspect every reply the page received. */
  function delivered(request: Request): void {
    if (watchesReply(routes, request.url())) {
      const response = request.existingResponse();
      if (response) {
        const reply: ReplyOperation = { url: request.url(), status: response.status(),
          method: request.method() };
        coverage.recordDelivery(reply);
      } else {
        const error = new ReplyCoverageFailure('A delivered API reply was not inspected.');
        trackInspection(replies, Promise.reject(error));
      }
    }
    finished(request);
  }
  function closed(): void {
    for (const completion of pending.values()) completion.resolve();
    pending.clear();
  }
  page.on('request', started);
  page.on('requestfinished', delivered);
  page.on('requestfailed', finished);
  page.on('close', closed);
  return pending;
}

/** Keep inspecting bodies independently of page navigations and Chromium shutdown. */
function listenForReplies(watcher: WatchedPage, replies: Promise<void>[],
  inspect: (body: string) => void): void {
  const { routes, session, pending, coverage } = watcher;
  /** Attach the pending body and retain its inspection through page changes. */
  function recordReply(request: ApiRequest, response: HttpReply): void {
    const body = Promise.withResolvers<string>();
    request.body = body;
    /** Retain the join outcome from the body that survives navigation. */
    async function inspectAndCount(): Promise<void> {
      const content = await inspectResponseBody(request.method, response, body.promise, inspect);
      if (response.url === routes.joinUrl && request.method === 'POST' && response.status === 200)
      {
        const raw: unknown = JSON.parse(content);
        const receipt = invitationJoinReceiptSchema.safeParse(raw);
        if (!receipt.success)
          throw new Error('Invalid invitation receipt');
        watcher.joinReceipt = receipt.data;
      }
      const reply = { ...response, method: request.method };
      coverage.recordInspection(reply, 'page');
    }
    // Keep a rejection for shutdown even if the page carries on after receiving the reply.
    trackInspection(replies, inspectAndCount());
  }
  /** Track a matching request even when Chromium reused the ID after a redirect. */
  function requestStarted(event: RequestStarted): void {
    const previous = pending.get(event.requestId);
    if (previous && event.redirectResponse) {
      // Record redirects too. Chromium reuses the request ID and drops the earlier body.
      recordReply(previous, event.redirectResponse);
      stopRequest(previous, new Error('Chromium did not keep the redirect body'));
      pending.delete(event.requestId);
    }
    if (watchesReply(routes, event.request.url)) {
      const completion = Promise.withResolvers<void>();
      pending.set(event.requestId, { method: event.request.method, completion });
    }
  }
  /** Check a matching reply even when the collector missed the start of its request. */
  function responseReceived(event: { requestId: string; response: HttpReply }): void {
    if (!watchesReply(routes, event.response.url)) return;
    let request = pending.get(event.requestId);
    if (!request) {
      const completion = Promise.withResolvers<void>();
      request = { method: '', completion };
      pending.set(event.requestId, request);
    }
    recordReply(request, event.response);
  }
  function requestFinished(event: { requestId: string }): void {
    const request = pending.get(event.requestId);
    if (!request) return;
    pending.delete(event.requestId);
    request.completion.resolve();
    if (request.body) {
      request.body.resolve(readBody(session, event.requestId));
    } else {
      const error = new ReplyCoverageFailure('A delivered API reply was not inspected.');
      trackInspection(replies, Promise.reject(error));
    }
  }
  function requestFailed(event: { requestId: string; errorText: string }): void {
    const request = pending.get(event.requestId);
    if (!request) return;
    pending.delete(event.requestId);
    stopRequest(request, new Error(event.errorText));
  }
  function sessionClosed(): void {
    watcher.closed = true;
    const cause = new Error('Chromium closed before the reply finished');
    for (const request of pending.values()) stopRequest(request, cause);
    pending.clear();
  }
  session.on('Network.requestWillBeSent', requestStarted);
  session.on('Network.responseReceived', responseReceived);
  session.on('Network.loadingFinished', requestFinished);
  session.on('Network.loadingFailed', requestFailed);
  session.on('close', sessionClosed);
}

/** Pair Chromium body inspections with independent delivery evidence from the page. */
export async function watchBrowserReplies(page: Page, origin: string, replies: Promise<void>[],
  inspect: (body: string) => void): Promise<void> {
  const routes = { apiRoot: `${origin}/api/`, joinUrl: origin + invitationJoinPath };
  const context = page.context();
  const session = await context.newCDPSession(page);
  const pending = new Map<string, ApiRequest>();
  // Observe page requests in Playwright too. Its actions can return before the other session
  // that reads the body reports the request, even after the server has received it.
  const coverage = new ReplyCoverage();
  const pageRequests = trackPageRequests(page, routes, coverage, replies);
  const watcher = { routes, session, pending, pageRequests, coverage, closed: false };
  listenForReplies(watcher, replies, inspect);
  // Keep bodies available when the page immediately navigates after a reply.
  await session.send('Network.configureDurableMessages', {
    maxTotalBufferSize: 32 * 1024 * 1024,
    maxResourceBufferSize: 8 * 1024 * 1024,
  });
  await session.send('Network.enable');
  watchedPages.set(page, watcher);

  async function inspectDirectReply(method: string, response: APIResponse): Promise<void> {
    const reply = { method, url: response.url(), status: response.status() };
    async function inspectAndCount(): Promise<void> {
      await inspectResponseBody(method, reply, response.text(), inspect);
      coverage.recordInspection(reply, 'direct');
    }
    const inspection = inspectAndCount();
    trackInspection(replies, inspection);
    await inspection;
  }
  inspectDirectJourneyReplies(page, inspectDirectReply);
}

/**
 * Keep an invited person on their invitation until they join. The normal sign-in page
 * asks for a workspace destination, which a person without membership cannot read yet.
 */
export async function beginProviderSignIn(page: Page, origin: string, replies: Promise<void>[],
  invitation?: { memberId: string; invitationId: string }): Promise<void> {
  if (invitation) {
    const member = encodeURIComponent(invitation.memberId);
    const invite = encodeURIComponent(invitation.invitationId);
    await navigateWithReplies(page, origin + '/join/' + member + '/' + invite, replies);
    const accept = page.getByRole('link', { name: 'Sign in to accept', exact: true });
    await accept.click();
    return;
  }
  await navigateWithReplies(page, origin, replies);
  const signIn = page.getByRole('button', { name: 'Continue with single sign-on', exact: true });
  await signIn.click();
}

/** Accept through the invitation page and let onboarding wait for membership to apply. */
export async function acceptProviderInvitation(page: Page, origin: string, displayName: string,
  memberId: string, replies: Promise<void>[]): Promise<void> {
  const name = page.getByRole('textbox', { name: 'Display name', exact: true });
  await name.fill(displayName);
  const accept = page.getByRole('button', { name: 'Accept invitation', exact: true });
  /** Match only the acceptance command emitted by this page. */
  function isJoin(response: Response): boolean {
    return response.url() === origin + invitationJoinPath && response.request().method() === 'POST';
  }
  const joined = page.waitForResponse(isJoin);
  const clicked = accept.click();
  const [response] = await Promise.all([joined, clicked]);
  assert.equal(response.status(), 200, 'The separately signed-in person can accept');
  await page.waitForURL(`${origin}/welcome/survey`);
  await waitForBrowserReplies(page, replies);
  const receipt = watchedPages.get(page)?.joinReceipt;
  assert(receipt, 'The browser must inspect the join receipt');
  assert.equal(receipt.status, InvitationJoinStatus.Joined, 'The invitation creates a fresh membership');
  assert.equal(receipt.memberId === memberId, true, 'The receipt belongs to the invited membership');
}

export async function navigateWithReplies(page: Page, url: string,
  replies: Promise<void>[]): Promise<void> {
  await waitForBrowserReplies(page, replies);
  await page.goto(url);
}

/** Stop background polling during Pod recreation without closing the signed-in sessions. */
export async function leavePagesForRestart(browser: Browser, replies: Promise<void>[]): Promise<void> {
  const contexts = browser.contexts();
  const pages = contexts.flatMap(browserContextPages);
  for (const page of pages) {
    await navigateWithReplies(page, 'about:blank', replies);
  }
  // Check any replies that arrived as a page was leaving before taking the server offline.
  for (const page of pages) {
    await waitForBrowserReplies(page, replies);
  }
}

function requestFinished(request: ApiRequest): Promise<void> {
  return request.completion.promise;
}

function pageRequestFinished(completion: PromiseWithResolvers<void>): Promise<void> {
  return completion.promise;
}

async function waitForPendingRequests(watcher: WatchedPage): Promise<void> {
  const { pending, pageRequests } = watcher;
  while (pending.size + pageRequests.size > 0) {
    const requests = Array.from(pending.values(), requestFinished);
    const pageCompletions = Array.from(pageRequests.values(), pageRequestFinished);
    const completions = [...requests, ...pageCompletions];
    await Promise.all(completions);
  }
}

async function waitForCompletion(completion: Promise<void>, message: string): Promise<void> {
  const limit = Promise.withResolvers<void>();
  function timedOut(): void {
    limit.reject(new Error(message));
  }
  const timer = setTimeout(timedOut, 30_000);
  try {
    await Promise.race([completion, limit.promise]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitForIdle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  // A settled page can start API requests after the browser first reports it idle.
  const watcher = watchedPages.get(page);
  if (!watcher) return;
  const completion = waitForPendingRequests(watcher);
  await waitForCompletion(completion, 'Browser API requests did not finish before navigation');
}

/** Check every session's replies before leaving the page, even on the first sign-in. */
export async function waitForBrowserReplies(page: Page, replies: Promise<void>[]): Promise<void> {
  await waitForIdle(page);
  // Another account can have an unread reply even when this page is idle.
  const inspections = inspectReplies(replies);
  await waitForCompletion(inspections, 'Browser reply inspection did not finish before navigation');
}

/** Block new watched requests while Chromium finishes replies already on their way. */
async function stopNewRequests(page: Page): Promise<void> {
  const watcher = watchedPages.get(page);
  if (watcher) {
    const { apiRoot, joinUrl } = watcher.routes;
    const urls = [`${apiRoot}*`, joinUrl];
    await watcher.session.send('Network.setBlockedURLs', { urls });
  }
}

async function inspectReplies(replies: Promise<void>[]): Promise<void> {
  let checked = 0;
  while (checked < replies.length) {
    const batch = replies.slice(checked);
    checked += batch.length;
    await Promise.all(batch);
  }
}

async function closeWatchedPage(page: Page): Promise<void> {
  const watcher = watchedPages.get(page);
  if (watcher?.closed) throw new Error('Chromium stopped reporting API replies before page close');
  await page.close();
}

export async function finishBrowserReplies(browser: Browser,
  replies: Promise<void>[], recordFailure?: ShutdownFailure,
  expected: ExpectedBrowserReplies = new Map()): Promise<void> {
  const contexts = browser.contexts();
  const pages = contexts.flatMap(browserContextPages);
  async function drainBeforeClose(): Promise<void> {
    for (const page of pages) await stopNewRequests(page);
    const inspection = inspectReplies(replies);
    await waitForCompletion(inspection, 'Chromium did not finish replies it had already received');
  }
  async function drainAfterClose(): Promise<void> {
    // Keep watching until Chromium closes each page. Only then can a request with
    // no observed reply be left out. Any reply announced during close still counts.
    for (const page of pages) {
      const watcher = watchedPages.get(page);
      if (watcher && (!page.isClosed() || !watcher.closed)) {
        throw new Error('Chromium did not confirm the end of API reply collection');
      }
    }
    await inspectReplies(replies);
    for (const page of pages) {
      const coverage = watchedPages.get(page)?.coverage;
      coverage?.checkDeliveries();
      const operations = expected.get(page);
      if (operations && !coverage) {
        throw new ReplyCoverageFailure('A required page was not watched for API replies.');
      }
      if (operations) {
        coverage?.checkOperations(operations);
      }
    }
    for (const page of expected.keys()) {
      if (!pages.includes(page)) {
        throw new ReplyCoverageFailure('A required page closed before API replies were checked.');
      }
    }
  }
  await runShutdownStep('draining the collector', drainBeforeClose, recordFailure);
  for (const page of pages) {
    const closePage = closeWatchedPage.bind(undefined, page);
    await runShutdownStep('closing pages', closePage, recordFailure);
  }
  for (const context of contexts) {
    const closeContext = context.close.bind(context);
    await runShutdownStep('closing the context', closeContext, recordFailure);
  }
  const closeBrowser = browser.close.bind(browser);
  await runShutdownStep('closing the browser', closeBrowser, recordFailure);
  await runShutdownStep('draining the collector', drainAfterClose, recordFailure);
}

function browserContextPages(context: BrowserContext): Page[] {
  return context.pages();
}
