import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { completePersonalWelcome } from '../dev-stack/browser-persona.ts';
import type { ChargedBudgetJourney } from '../dev-stack/charged-budget-journey.ts';
import { checkBlockedFirstChat, checkReplyAfterReload, checkUnassignedChat, sendFirstReply,
  unlockWithoutAutoSend, watchMessagePosts } from './first-reply-journey.ts';

export type FirstReplyJourney = Required<Pick<ChargedBudgetJourney,
  'member' | 'admin' | 'origin' | 'readRequestCount' | 'capture' | 'step' | 'beforeNavigate'>> & {
  connect: (admin: Page) => Promise<void>;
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

/** Prove that finishing welcome offers a way forward without promising a working chat. */
async function openBlockedWorkspace(journey: FirstReplyJourney) {
  const { member, origin, capture, step, beforeNavigate } = journey;
  step('member welcome without a provider',
    'A new member must finish welcome while the organisation has no model provider.');
  await completePersonalWelcome(member, origin);
  await checkBlockedFirstChat(member);
  const ready = member.getByRole('link', { name: 'Start a new chat', exact: true });
  assert.equal(await ready.count(), 0, 'Saving the welcome must not promise a working chat');
  for (const width of widths) {
    await capture(member, 'welcome-without-model', width);
  }
  const workspace = member.getByRole('link', { name: 'Open workspace', exact: true });
  await beforeNavigate(member);
  await workspace.click();
  await member.waitForURL(origin + '/workspace');
}

/** Leave the waiting member on the same page while the admin connects the provider. */
async function checkBlockedWorkspace(journey: FirstReplyJourney) {
  const { member, capture, step } = journey;
  const outcomes = [];
  for (const width of widths) {
    const check = `blocked first chat at ${width}px`;
    step(check, 'The member must see a way forward and be unable to send or upload.');
    const viewport = { width, height: width === 390 ? 844 : 900 };
    await member.setViewportSize(viewport);
    await checkBlockedFirstChat(member);
    await capture(member, 'blocked-first-chat', width);
    const outcome = { check, result: 'PASS' };
    outcomes.push(outcome);
  }
  return outcomes;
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
  const { member, admin, connect, capture, readRequestCount, step } = journey;
  await openBlockedWorkspace(journey);
  const outcomes = await checkBlockedWorkspace(journey);
  const posts = watchMessagePosts(member);
  try {
    const colleague = await checkColleagueRoute(journey);
    outcomes.push(colleague);
    step('Settings setup', 'A separate admin must connect the model for the waiting member.');
    await connect(admin);
    step('first chat unlock without auto-send', 'Rechecking must never send a message.');
    const unlocked = await unlockWithoutAutoSend(member, readRequestCount, posts);
    const unlockOutcome = { check: 'first chat unlocked without auto-send', result: 'PASS',
      recheck: unlocked.recheck };
    outcomes.push(unlockOutcome);
    step('single first reply', 'One message must get the free provider’s reply.');
    const conversation = await sendFirstReply(member, replyTimeout);
    posts.assertSingle(conversation);
    const after = await readRequestCount();
    assert(after > unlocked.before, 'The free provider answered the first message');
    await capture(member, 'first-reply', 390);
    const reloaded = await checkReloads(journey, conversation, posts);
    outcomes.push(...reloaded);
    return outcomes;
  } finally {
    posts.stop();
  }
}
