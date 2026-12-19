import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { readJourneyApi } from '../dev-stack/browser-api.ts';
import { approvePersona, finishSavedWelcome } from '../dev-stack/browser-persona.ts';
import type { ChargedBudgetJourney } from '../dev-stack/charged-budget-journey.ts';
import { checkBlockedFirstChat, checkReplyAfterReload, checkUnassignedChat, sendFirstReply,
  unlockWithoutAutoSend, watchMessagePosts } from './first-reply-journey.ts';

export type FirstReplyJourney = Required<Pick<ChargedBudgetJourney,
  'owner' | 'member' | 'admin' | 'origin' | 'readRequestCount' | 'capture' | 'step' |
  'beforeNavigate'>> & {
  connectProvider: (owner: Page) => Promise<void>;
  checkWelcomeLogs: () => Promise<void>;
};

const widths = [1280, 390];
const replyTimeout = 120_000;

/** Use the separate admin account to check colleague chat before enabling any model. */
async function checkColleagueRoute(journey: FirstReplyJourney) {
  const { admin, origin, beforeNavigate, capture, step } = journey;
  const check = 'colleague chat without a personal assistant';
  step(check, 'Someone invited without an assistant must be able to choose a colleague.');
  await beforeNavigate(admin);
  await admin.goto(origin + '/welcome/survey');
  const skip = admin.getByRole('button', { name: 'Skip welcome setup', exact: true });
  await skip.click();
  await admin.waitForURL(origin + '/workspace');
  const colleague = await checkUnassignedChat(admin);
  for (const width of widths) {
    await capture(admin, 'without-assistant', width);
    assert.equal(await colleague.isVisible(), true, 'The colleague link stays visible');
  }
  await beforeNavigate(admin);
  await colleague.click();
  await admin.waitForURL(origin + '/workspace/direct');
  const search = admin.getByRole('searchbox', { name: 'Search colleagues' });
  await search.fill('Package member');
  const colleagueName = { name: /^Package member\s*Add person$/u };
  const person = admin.getByRole('button', colleagueName);
  await person.click();
  const select = admin.getByRole('button', { name: 'Use selection', exact: true });
  await select.click();
  const message = admin.getByRole('textbox', { name: 'Message', exact: true });
  await message.waitFor();
  assert.equal(await message.isEditable(), true, 'The person can write a direct message');
  return { check, result: 'PASS' };
}

/** Follow the approved persona’s link, so a missing path into welcome fails the journey. */
async function openApprovedWelcome(page: Page, journey: FirstReplyJourney) {
  const { origin, beforeNavigate } = journey;
  await beforeNavigate(page);
  await approvePersona(page);
  const welcome = page.getByRole('link', { name: 'Continue to welcome', exact: true });
  await welcome.waitFor();
  assert.equal(await welcome.getAttribute('href'), '/welcome');
  await beforeNavigate(page);
  await welcome.click();
  await page.waitForURL(origin + '/welcome');
}

/** Leave the waiting member on the welcome page while the owner connects the provider. */
async function checkBlockedWelcome(journey: FirstReplyJourney) {
  const { member, capture, step } = journey;
  step('member welcome without a provider',
    'The approved persona must lead to a setup notice while the organisation has no model.');
  await openApprovedWelcome(member, journey);
  const outcomes = [];
  for (const width of widths) {
    const check = `blocked first chat at ${width}px`;
    step(check, 'The member must see setup advice without a transcript or welcome controls.');
    const viewport = { width, height: width === 390 ? 844 : 900 };
    await member.setViewportSize(viewport);
    await checkBlockedFirstChat(member);
    await capture(member, 'blocked-first-chat', width);
    const outcome = { check, result: 'PASS' };
    outcomes.push(outcome);
  }
  return outcomes;
}

/** Set up the provider through the fresh owner’s welcome and finish the saved welcome. */
async function connectFromWelcome(journey: FirstReplyJourney) {
  const { owner, origin, step, beforeNavigate, capture, connectProvider } = journey;
  step('owner welcome without a provider', 'The fresh owner must have welcome left to finish.');
  const response = await readJourneyApi(owner, `${origin}/api/onboarding/welcome`);
  assert.equal(response.status(), 200);
  const welcome = await response.json() as { status: string };
  assert.equal(welcome.status, 'not_started', 'The packaged owner starts with a fresh welcome');
  await openApprovedWelcome(owner, journey);
  step('model setup from welcome', 'The owner’s welcome must lead to Models & providers.');
  const notice = owner.getByRole('region', { name: 'Personal chat setup', exact: true });
  const modelSetup = notice.getByRole('link', { name: 'Set up a model', exact: true });
  await modelSetup.waitFor();
  const modelRoute = '/org/models?from=welcome';
  assert.equal(await modelSetup.getAttribute('href'), modelRoute);
  await capture(owner, 'owner-welcome-model-setup', 1280);
  await beforeNavigate(owner);
  await modelSetup.click();
  await owner.waitForURL(origin + modelRoute);
  const heading = owner.getByRole('heading', { name: 'Models & providers', exact: true });
  await heading.waitFor();
  await connectProvider(owner);
  const check = 'owner finishes welcome after setting up a model';
  step(check, 'The models page must return the owner to the welcome they can now finish.');
  const returnLink = owner.getByRole('link', { name: 'Return to welcome', exact: true });
  await returnLink.waitFor();
  assert.equal(await returnLink.getAttribute('href'), '/welcome');
  await beforeNavigate(owner);
  await returnLink.click();
  await owner.waitForURL(origin + '/welcome');
  await finishSavedWelcome(owner);
  return { check, result: 'PASS' };
}

/** Recheck availability, finish the saved welcome and open a composer with no message sent. */
async function openFirstChat(journey: FirstReplyJourney,
  posts: ReturnType<typeof watchMessagePosts>) {
  const { member, readRequestCount, beforeNavigate, step } = journey;
  step('first chat unlock without auto-send', 'Check again must allow the member to continue.');
  const before = await unlockWithoutAutoSend(member, readRequestCount, posts);
  step('member finishes welcome', 'A ready personal assistant must allow welcome to finish.');
  await finishSavedWelcome(member);
  const startChat = member.getByRole('link', { name: 'Start a new chat', exact: true });
  await startChat.waitFor();
  assert.equal(await startChat.getAttribute('href'), '/workspace?new=1');
  await beforeNavigate(member);
  await startChat.click();
  const composer = member.getByRole('textbox', { name: 'Message your agent', exact: true });
  await composer.waitFor();
  const workspace = new URL(member.url());
  assert.equal(workspace.pathname, '/workspace');
  assert.equal(await composer.isEnabled(), true, 'Welcome leads to an enabled composer');
  const after = await readRequestCount();
  posts.assertNone();
  assert.equal(after, before, 'Finishing welcome and opening chat make no model calls');
  return before;
}

/** Inspect each pending API response before reload so navigation cannot hide a disclosure. */
async function checkReloads(journey: FirstReplyJourney, conversation: string,
  posts: ReturnType<typeof watchMessagePosts>) {
  const { member, capture, step, beforeNavigate } = journey;
  const outcomes = [];
  for (const width of widths) {
    const check = `first reply after reload at ${width}px`;
    step(check, 'The same conversation must keep one message and one reply after reload.');
    const viewport = { width, height: width === 390 ? 844 : 900 };
    await member.setViewportSize(viewport);
    await beforeNavigate(member);
    await checkReplyAfterReload(member, replyTimeout, conversation);
    await capture(member, 'first-reply-reload', width);
    posts.assertSingle(conversation);
    const outcome = { check, result: 'PASS' };
    outcomes.push(outcome);
  }
  return outcomes;
}

/** Observe the member before setup so an immediate automatic send cannot go unnoticed. */
export async function checkFirstReply(journey: FirstReplyJourney) {
  const { member, capture, readRequestCount, step } = journey;
  const posts = watchMessagePosts(member);
  try {
    const outcomes = await checkBlockedWelcome(journey);
    const colleague = await checkColleagueRoute(journey);
    outcomes.push(colleague);
    const ownerWelcome = await connectFromWelcome(journey);
    outcomes.push(ownerWelcome);
    const before = await openFirstChat(journey, posts);
    await journey.checkWelcomeLogs();
    const unlockOutcome = { check: 'first chat unlocked without auto-send', result: 'PASS' };
    outcomes.push(unlockOutcome);
    step('single first reply', 'One message must get the free provider’s reply.');
    const conversation = await sendFirstReply(member, replyTimeout);
    posts.assertSingle(conversation);
    const after = await readRequestCount();
    assert(after > before, 'The free provider answered the first message');
    await capture(member, 'first-reply', 390);
    const reloaded = await checkReloads(journey, conversation, posts);
    outcomes.push(...reloaded);
    return outcomes;
  } finally {
    posts.stop();
  }
}
