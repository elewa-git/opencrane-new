import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { Locator, Page } from 'playwright';
import { assertAuditMoney, openTurnSpending, readSuccessfulTurnAudit } from './browser-audit.ts';
import { budgetFieldAmount, findBudgetNoticeForPrompt, loadBudgetEditor, readBudgetSummary,
  saveBudgetCeiling, scopedBudget, type JourneyBudgetCeiling } from './browser-budgets.ts';
import { openBudgetConversation, prepareBudgetAssistant, type BudgetAssistant }
  from './budget-fixture.ts';
import { answer, sendForReply } from './real-model-journey.ts';
import type { BeforePageNavigation } from './browser-signin.ts';

const expectedChargeCents = 1;

export type ChargedBudgetJourney = {
  owner: Page;
  admin: Page;
  member: Page;
  memberId: string;
  origin: string;
  readRequestCount: () => Promise<number>;
  capture: (page: Page, name: string, width: number) => Promise<void>;
  step: (check: string, detail: string) => void;
  beforeNavigate?: BeforePageNavigation;
};

/**
 * Wait for the paying group’s total to increase because the usage report can arrive after the
 * reply.
 */
async function waitForCharge(admin: Page, origin: string, groupId: string, previousCents: number) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const budget = await readBudgetSummary(admin, origin);
    const group = scopedBudget(budget, 'paying_group', groupId);
    if (budgetChargeSettled(group, previousCents)) {
      return group.monthCents;
    }
    await delay(100);
  }
  assert.fail('Spending records the actual charge');
}

/**
 * Check the full spending line on the paying group’s card to distinguish its spending from
 * the ceiling, the amount left and other cards.
 */
async function showSettledCost(journey: ChargedBudgetJourney, groupId: string, spentCents: number,
  ceilingCents: number) {
  const { admin, origin, beforeNavigate } = journey;
  await loadBudgetEditor(admin, origin, undefined, beforeNavigate);
  const heading = admin.getByRole('heading', { name: `Paying group · ${groupId}`, exact: true });
  const cards = admin.getByRole('article');
  const card = cards.filter({ has: heading });
  const spent = budgetFieldAmount(spentCents);
  const ceiling = budgetFieldAmount(ceilingCents);
  const spending = card.getByText(`€${spent} of €${ceiling} spent`, { exact: true });
  await spending.waitFor({ state: 'visible' });
}

export async function chooseMemoryFreeTurn(member: Page) {
  const mode = member.getByRole('group', { name: 'Turn memory mode', exact: true });
  const choice = { name: 'Start a fresh memory-free turn', exact: true };
  const button = mode.getByRole('button', choice);
  await button.click();
}

async function refuseNextTurn(member: Page, prompt: string) {
  await chooseMemoryFreeTurn(member);
  await sendForReply(member, prompt);
  const notice = await findBudgetNoticeForPrompt(member, prompt);
  const reached = notice.getByText(/^Group monthly limit reached/u);
  await reached.waitFor({ state: 'visible' });
  const nextStep = notice.getByText(/Ask an admin to review the limit/u);
  await nextStep.waitFor({ state: 'visible' });
}

/**
 * Check the charge for the exact history entry and capture the view without an upfront
 * reservation.
 */
async function showTurnCost(journey: ChargedBudgetJourney, auditId: string, width: number) {
  const { admin, origin, beforeNavigate, capture } = journey;
  await beforeNavigate?.(admin);
  const spending = await openTurnSpending(admin, origin, auditId);
  await expectVisibleCents(spending, 'Charge', expectedChargeCents);
  const reservation = spending.getByText('Reservation', { exact: true });
  assert.equal(await reservation.count(), 0, 'No upfront charge is shown');
  await capture(admin, 'turn-spending', width);
}

async function expectVisibleCents(spending: Locator, label: string, cents: number) {
  const unit = cents === 1 ? 'cent' : 'cents';
  const term = spending.getByText(label, { exact: true });
  const value = term.locator('xpath=following-sibling::dd[1]');
  await value.waitFor({ state: 'visible' });
  const text = await value.innerText();
  assert.equal(text, `${cents} ${unit}`, `Change history shows the matching turn's ${label}`);
}

/**
 * Follow a member’s paid reply through spending and history at one screen size. Lower the limit
 * and check that the next request never reaches the provider.
 */
async function qualifyWidth(journey: ChargedBudgetJourney, assistant: BudgetAssistant,
  width: number) {
  const { admin, member, origin, readRequestCount, capture, step, beforeNavigate } = journey;
  const { groupId } = assistant;
  const viewport = { width, height: width === 390 ? 844 : 900 };
  await admin.setViewportSize(viewport);
  await member.setViewportSize(viewport);
  step(`save monthly ceiling at ${width}px`, 'Spending must confirm the saved group ceiling.');
  const scope = 'paying_group';
  const ceilingCents = 500;
  const initialLimit: JourneyBudgetCeiling = { scope, scopeId: groupId, cents: ceilingCents };
  const starting = await saveBudgetCeiling(admin, origin, initialLimit, beforeNavigate);
  const startingGroup = scopedBudget(starting, scope, groupId);
  const previousCents = startingGroup.monthCents;
  await capture(admin, 'monthly-ceiling', width);

  step(`open member chat at ${width}px`, 'The shared assistant session must open for the member.');
  await openBudgetConversation(member, origin, assistant, beforeNavigate);
  step(`charge member turn at ${width}px`,
    'The member must receive a reply and Spending must show its charge in whole euro cents.');
  const requestsBefore = await readRequestCount();
  // Exercise a saved reply without depending on private-memory deployment settings.
  await chooseMemoryFreeTurn(member);
  const prompt = `Say hello briefly at ${width}px.`;
  await answer(member, prompt, [/^Hello from your computer\.$/u], beforeNavigate);
  const spentCents = await waitForCharge(admin, origin, groupId, previousCents);
  const { row } = await readSuccessfulTurnAudit(member, origin, prompt);
  assert.equal(row.requesterId, journey.memberId, 'History shows the member who sent the turn');
  const { auditId, reservedCents, chargedCents } = await assertAuditMoney(admin, origin, row);
  const requestsAfterReply = await readRequestCount();
  const observation = {
    reservedCents,
    chargedCents,
    spentCents,
    previousCents,
    requestsBefore,
    requestsAfterReply,
  };
  assertChargedTurn(observation);
  await capture(member, 'charged-reply', width);
  step(`read turn spending at ${width}px`,
    'Change history must show only the 1-cent charge for this turn.');
  await showTurnCost(journey, auditId, width);
  await showSettledCost(journey, groupId, spentCents, ceilingCents);
  await capture(admin, 'settled-spending', width);

  step(`lower monthly ceiling at ${width}px`, 'The saved ceiling must be below recorded spending.');
  const loweredCents = spentCents - 1;
  const loweredLimit: JourneyBudgetCeiling = { scope, scopeId: groupId, cents: loweredCents };
  const lowered = await saveBudgetCeiling(admin, origin, loweredLimit, beforeNavigate);
  const loweredGroup = scopedBudget(lowered, scope, groupId);
  assertBelowRecordedSpending(loweredGroup.monthCents, loweredCents);
  await capture(admin, 'lowered-ceiling', width);

  step(`refuse next turn at ${width}px`,
    'Chat must explain the group limit and the stand-in request count must stay the same.');
  await refuseNextTurn(member, `Try another answer at ${width}px.`);
  const requestsAfterRefusal = await readRequestCount();
  assertRefusedRequestCount(requestsAfterRefusal, requestsAfterReply);
  await capture(member, 'budget-refused', width);
  return {
    check: `monthly spending and chat refusal at ${width}px`,
    result: 'PASS',
    width,
    ceilingCents,
    reservedCents,
    chargedCents,
    spentCents,
    loweredCents,
    requestsBefore,
    requestsAfterReply,
    requestsAfterRefusal,
  };
}

/**
 * Exercise the same shared assistant on desktop and mobile widths using separate administrator
 * and member sessions.
 */
export async function chargedBudgetJourney(journey: ChargedBudgetJourney) {
  const { owner, origin, memberId, step } = journey;
  step('budget journey setup', 'The shared assistant must be available to the member.');
  const assistant = await prepareBudgetAssistant(owner, [], origin, memberId);
  const outcomes = [];
  for (const width of [1280, 390]) {
    const outcome = await qualifyWidth(journey, assistant, width);
    outcomes.push(outcome);
    console.log(`PASS ${width}px: charged ` +
      `${outcome.chargedCents} cents, refused at ${outcome.loweredCents} cents with ` +
      `${outcome.requestsAfterRefusal} stand-in requests before and after refusal`);
  }
  return outcomes;
}

type GroupSpend = { monthCents: number; reservedCents: number };

/** Wait for an increase in reported spending with no money still set aside. */
export function budgetChargeSettled(group: GroupSpend, previousCents: number): boolean {
  return group.monthCents > previousCents && group.reservedCents === 0;
}

type TurnChargeObservation = {
  reservedCents: number;
  chargedCents: number;
  spentCents: number;
  previousCents: number;
  requestsBefore: number;
  requestsAfterReply: number;
};

/**
 * Match one request at the test provider to the one-cent increase in spending and the charge
 * recorded for that turn.
 */
export function assertChargedTurn(observation: TurnChargeObservation): void {
  const { reservedCents, chargedCents, spentCents, previousCents,
    requestsBefore, requestsAfterReply } = observation;
  assert.equal(reservedCents, 0, 'The call must have no upfront charge');
  assert.equal(chargedCents, expectedChargeCents,
    `The qualification tariff must charge ${expectedChargeCents} cent`);
  assert.equal(spentCents - previousCents, chargedCents, 'Spending shows this turn’s charge');
  assert.equal(requestsAfterReply, requestsBefore + 1, 'One member call reached the stand-in');
}

export function assertBelowRecordedSpending(spentCents: number, loweredCents: number): void {
  assert(spentCents > loweredCents, 'The saved ceiling is below recorded spending');
}

export function assertRefusedRequestCount(after: number, before: number): void {
  assert.equal(after, before, 'The refused call did not reach the stand-in');
}
