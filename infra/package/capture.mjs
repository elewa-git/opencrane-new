import '../dev-stack/journey-entry.ts';
import { requireStandInJourney } from '../dev-stack/journey-guard.ts';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { completeProviderSignIn } from '../dev-stack/browser-signin.ts';
import { approvePersona } from '../dev-stack/browser-persona.ts';
import { directory, readEnv } from '../dev-stack/config.ts';
import { verifyPackageOwner } from '../dev-stack/packaged.ts';
import { checkCollectorOwner, checkHistoryRefusal } from './journey-check.ts';
import { browserFailure } from './browser-capture.ts';
import { secondary, stackId } from '../dev-stack/identity.ts';

assert(secondary, 'Capture requires a claimed secondary slot');
const settings = await readEnv('settings');
requireStandInJourney(settings);
const port = 25000 + Number(stackId) * 100 + 6;
const origin = `http://127.0.0.1:${port}`;
const binding = JSON.parse(process.env['PACKAGE_JOURNEY_BINDING'] ?? 'null');
assert(!binding || binding.origin === origin, 'Journey origin differs from the claimed loopback');
let output = 'docs/process/p5-1-live';
if (binding) output = `${directory}/package-journey/${binding.installId}`;
const prefix = process.argv[2];
assert(/^fresh-[12]-$/u.test(prefix), 'Pass fresh-1- or fresh-2- as the capture prefix');
const setup = JSON.parse(await readFile(`${directory}/zitadel.json`, 'utf8'));
const owner = setup.users.owner;
const signIns = [];
let stage = 'browser launch';
let browser;

async function completeChatTurn(page, width) {
  const composer = page.getByRole('textbox', { name: 'Message your agent' });
  await composer.waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.querySelector('.skeleton'));
  await page.keyboard.press('Control+n');
  await page.getByText('Draft', { exact: true }).waitFor();
  const prompt = `Lost reply check at ${width}px.`;
  const firstSend = await dropFirstMessageResponse(page, composer, prompt);
  await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
  assert(firstSend.statusFailures() > 0, 'The lost connection did not block the status check');
  firstSend.recoverConnection();
  const retryRead = waitForSavedChangeRead(page, firstSend.conversationId, firstSend.commandId);
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  const savedChange = await retryRead;
  assert.equal(savedChange.status(), 200, 'Retry could not read the saved command');
  assert.equal(firstSend.postCount(), 1, 'Retry sent the message a second time');
  await page.getByRole('article', { name: 'Your message', exact: true })
    .filter({ hasText: prompt }).waitFor();
  await page.reload();
  const message = page.getByRole('article', { name: 'Your message', exact: true })
    .filter({ hasText: prompt });
  await message.waitFor();
  const messagesAfterReload = await message.count();
  assert.equal(messagesAfterReload, 1, 'Reload must show the saved message once');
  await page.unroute('**/api/conversations/**');
  await page.screenshot({ path: `${output}/${prefix}lost-reply-${width}.png`, fullPage: true });
  const passMessageStart = 'PASS lost reply, same-command Retry and one saved message after reload';
  const passMessage = `${passMessageStart} at ${width}px`;
  console.log(passMessage);
  return {
    conversationId: firstSend.conversationId,
    firstSaveStatus: firstSend.savedStatus(),
    statusFailuresBeforeRecovery: firstSend.statusFailures(),
    retryStatus: savedChange.status(),
    postCount: firstSend.postCount(),
    messagesAfterReload,
  };
}

async function dropFirstMessageResponse(page, composer, prompt) {
  let commandId;
  let conversationId;
  let savedStatus;
  let postCount = 0;
  let statusFailures = 0;
  let connectionRecovered = false;

  async function dropResponse(route) {
    const request = route.request();
    const requestUrl = new URL(request.url());
    const path = requestUrl.pathname;
    const isMessagePost = request.method() === 'POST'
      && /\/api\/conversations\/[^/]+\/messages$/u.test(path);

    if (isMessagePost) {
      postCount += 1;
      const body = request.postDataJSON();
      commandId = body.id;
      conversationId = path.split('/')[3];
      // Send the real request first, then drop the reply before it reaches the browser.
      const response = await route.fetch();
      savedStatus = response.status();
      await route.abort('failed');
      return;
    }

    const isSavedChangeRead = request.method() === 'GET' && commandId
      && path === `/api/conversations/${conversationId}/changes/${commandId}`;
    if (isSavedChangeRead && !connectionRecovered) {
      statusFailures += 1;
      await route.abort('failed');
      return;
    }
    await route.continue();
  }

  page.route('**/api/conversations/**', dropResponse);
  const firstMessageRequest = page.waitForRequest(isMessagePost);
  await composer.fill(prompt);
  await composer.press('Enter');
  await firstMessageRequest;
  assert.equal(savedStatus, 200,
    'The server did not save the message before its reply was dropped');
  assert(commandId, 'The sent message has no command id');
  assert(conversationId, 'The sent message has no conversation id');
  const uncertainNotice = page.getByText(
    "We couldn't tell whether your message was recorded.", { exact: false });
  await uncertainNotice.waitFor();

  function recoverConnection() {
    connectionRecovered = true;
  }

  function countStatusFailures() {
    return statusFailures;
  }

  function countMessagePosts() {
    return postCount;
  }

  function readSavedStatus() {
    return savedStatus;
  }

  return { commandId, conversationId, postCount: countMessagePosts,
    savedStatus: readSavedStatus, statusFailures: countStatusFailures, recoverConnection };
}

function waitForSavedChangeRead(page, conversationId, commandId) {
  const expectedPath = `/api/conversations/${conversationId}/changes/${commandId}`;
  function isSavedChangeRead(response) {
    const request = response.request();
    return request.method() === 'GET' && new URL(response.url()).pathname === expectedPath;
  }
  return page.waitForResponse(isSavedChangeRead);
}

function isMessagePost(request) {
  return request.method() === 'POST'
    && /\/api\/conversations\/[^/]+\/messages$/u.test(new URL(request.url()).pathname);
}

try {
  if (binding) checkCollectorOwner(binding, await verifyPackageOwner());
  browser = await chromium.launch({ headless: true, channel: 'chromium' });
  await mkdir(output, { recursive: true });
  for (const width of [1280, 390]) {
    stage = `${width}px home`;
    const height = width === 390 ? 844 : 900;
    const context = await browser.newContext({ viewport: { width, height } });
    const page = await context.newPage();
    await page.goto(origin);
    stage = `${width}px SSO button`;
    const signIn = page.getByRole('button', { name: 'Continue with single sign-on' });
    await signIn.click();
    stage = `${width}px provider sign-in`;
    const password = await readFile(owner.passwordFile, 'utf8');
    await completeProviderSignIn(page, owner.login, password, origin, setup.issuer);
    stage = `${width}px session`;
    const response = await page.request.get(`${origin}/auth/me`);
    const session = await response.json();
    assert.equal(session.authenticated, true);
    assert.equal(session.user?.sub, owner.id);
    if (width === 1280) {
      // Finish the owner's one-time survey before the later mobile sign-in.
      stage = `${width}px first sign-in survey`;
      await approvePersona(page);
    }
    stage = `${width}px signed-in page`;
    await page.goto(`${origin}/workspace`);
    const workspace = page.locator('oc-workspace');
    await workspace.waitFor();
    await page.screenshot({ path: `${output}/${prefix}signed-in-${width}.png`, fullPage: true });
    stage = `${width}px chat turn`;
    const chatOutcome = await completeChatTurn(page, width);
    if (binding) {
      stage = `${width}px history refusal`;
      const viewport = { width, height: 900 };
      const anonymousOptions = { viewport };
      const anonymous = await browser.newContext(anonymousOptions);
      try {
        const history = await anonymous.request.get(
          `${origin}/api/conversations/${encodeURIComponent(chatOutcome.conversationId)}/messages`,
          { maxRedirects: 0 });
        checkHistoryRefusal(history.status(), await history.text());
      } finally {
        await anonymous.close();
      }
    }
    signIns.push({ width, authenticated: session.authenticated,
      subject: session.user?.sub, chat: chatOutcome,
      historyRefused: Boolean(binding) });
    await context.close();
    console.log(`PASS signed-in package screenshot at ${width}px`);
  }
  const result = binding ? { binding, outcomes: signIns } : signIns;
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(browserFailure(stage, error));
  process.exitCode = 1;
} finally {
  await browser?.close();
}
