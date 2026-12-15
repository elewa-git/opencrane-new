import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { chromium, type APIResponse, type Route } from 'playwright';
import { budgetFieldAmount } from '../dev-stack/browser-budgets.ts';
import { budgetAssistantIsReady, budgetChangeIsReady } from '../dev-stack/budget-fixture.ts';
import { assertBelowRecordedSpending, assertChargedTurn, assertRefusedRequestCount,
  budgetChargeSettled, chargedBudgetJourney } from '../dev-stack/charged-budget-journey.ts';

function checksProjectionProgress(): void {
  assert.equal(budgetChangeIsReady({ content: 'current', iam: 'current' }), true);
  assert.equal(budgetChangeIsReady({ content: 'pending', iam: 'current' }), false);
  assert.equal(budgetChangeIsReady({ content: 'current', iam: 'pending' }), false);
}

test('budget setup waits for both the saved content and access updates', checksProjectionProgress);

function checksAssistantAvailability(): void {
  const ready = { assistantId: 'requested', status: 'ready', canStartSession: true };
  const another = { ...ready, assistantId: 'another' };
  const pending = { ...ready, status: 'pending' };
  const forbidden = { ...ready, canStartSession: false };
  assert.equal(budgetAssistantIsReady(ready, ready.assistantId), true);
  assert.equal(budgetAssistantIsReady(another, ready.assistantId), false);
  assert.equal(budgetAssistantIsReady(pending, ready.assistantId), false);
  assert.equal(budgetAssistantIsReady(forbidden, ready.assistantId), false);
}

test('budget setup requires the requested ready assistant and session access',
  checksAssistantAvailability);

function checksSettledSpending(): void {
  assert.equal(budgetChargeSettled({ monthCents: 2, reservedCents: 0 }, 1), true);
  assert.equal(budgetChargeSettled({ monthCents: 1, reservedCents: 0 }, 1), false);
  assert.equal(budgetChargeSettled({ monthCents: 2, reservedCents: 16 }, 1), false);
}

test('Spending must increase without any upfront charge',
  checksSettledSpending);

const charge = { reservedCents: 0, chargedCents: 1, spentCents: 2, previousCents: 1,
  requestsBefore: 5, requestsAfterReply: 6 };

function acceptsExpectedTurn(): void {
  assertChargedTurn(charge);
}

test('accepts the stand-in tariff, spending increase and one arrival', acceptsExpectedTurn);

const contradictions = [
  { observation: { ...charge, reservedCents: 16 },
    reason: /no upfront charge/u, label: 'an upfront charge' },
  { observation: { ...charge, chargedCents: 0, spentCents: 1 },
    reason: /charge 1 cent/u, label: 'zero charge' },
  { observation: { ...charge, chargedCents: 2, spentCents: 3 },
    reason: /charge 1 cent/u, label: 'wrong charge' },
  { observation: { ...charge, spentCents: 3 },
    reason: /Spending shows this turn/u, label: 'wrong spending increase' },
  { observation: { ...charge, requestsAfterReply: 7 },
    reason: /One member call/u, label: 'two provider arrivals' },
];
for (const { observation, reason, label } of contradictions) {
  function refusesContradiction(): void {
    const check = assertChargedTurn.bind(undefined, observation);
    assert.throws(check, reason);
  }
  test(`refuses a charge observation with ${label}`, refusesContradiction);
}

function refusesIncorrectCeilingAndCount(): void {
  assertBelowRecordedSpending(2, 1);
  const equalCeiling = assertBelowRecordedSpending.bind(undefined, 2, 2);
  assert.throws(equalCeiling, /below recorded spending/u);
  assertRefusedRequestCount(6, 6);
  const raisedCount = assertRefusedRequestCount.bind(undefined, 7, 6);
  assert.throws(raisedCount, /refused call did not reach the stand-in/u);
}

test('the saved ceiling must be lower than spending and refusal must keep the arrival count',
  refusesIncorrectCeilingAndCount);

const origin = 'https://packaged-spending-fixture.test';
const groupId = 'budget-journey';
const assistantId = 'team-budget-journey';
const memberId = 'budget-member';
const auditId = 'paid-turn-audit';

const workspace = `
<div role="group" aria-label="Turn memory mode">
  <button aria-label="Start a fresh memory-free turn">Memory-free</button>
</div>
<form><input aria-label="Message your agent"></form>
<section class="transcript" aria-busy="false"></section>
<script>
  const form = document.querySelector('form');
  const transcript = document.querySelector('.transcript');
  function addTurn(prompt, paid) {
    const posted = document.createElement('article');
    const message = document.createElement('p');
    message.textContent = prompt;
    posted.append(message);
    const reply = document.createElement('article');
    reply.setAttribute('aria-label', 'Agent reply');
    reply.innerHTML = paid
      ? '<p class="turn-status">Done</p><p class="prose">Hello from your computer.</p>'
      : '<oc-budget-stop-notice><p>Group monthly limit reached</p>' +
        '<p>Ask an admin to review the limit</p></oc-budget-stop-notice>';
    transcript.append(posted, reply);
  }
  const paidPrompt = sessionStorage.getItem(location.search);
  if (paidPrompt) addTurn(paidPrompt, true);
  async function send(event) {
    event.preventDefault();
    const prompt = form.querySelector('input').value;
    const response = await fetch('/fixture/chat', { method: 'POST', body: prompt });
    const { paid } = await response.json();
    if (paid) sessionStorage.setItem(location.search, prompt);
    addTurn(prompt, paid);
  }
  form.addEventListener('submit', send);
</script>`;

const history = `
<h1>Change history</h1>
<p>History loaded</p>
<form><input type="search" aria-label="Safe reference"></form>
<oc-audit><article><button class="row-button">Open record</button></article></oc-audit>
<dialog><dl aria-label="Turn spending"><dt>Charge</dt><dd>1 cent</dd></dl></dialog>
<script>
  async function search(event) {
    event.preventDefault();
    const reference = document.querySelector('input').value;
    await fetch('/api/org/history?' + new URLSearchParams({ reference }));
  }
  async function openRecord() {
    await fetch('/api/org/history/paid-turn-audit');
    document.querySelector('dialog').showModal();
  }
  document.querySelector('form').addEventListener('submit', search);
  document.querySelector('.row-button').addEventListener('click', openRecord);
</script>`;

/** Render the spent and remaining amounts in the same order as the Spending page. */
function moneyCard(heading: string, { monthCents, ceilingCents }: SpendingCardAmounts): string {
  const spent = budgetFieldAmount(monthCents);
  const ceiling = budgetFieldAmount(ceilingCents);
  const remaining = budgetFieldAmount(Math.max(0, ceilingCents - monthCents));
  return `
<article>
  <h3>${heading}</h3>
  <div class="amount"><strong>€${spent}</strong> of €${ceiling} spent</div>
  <p class="remaining">€${remaining} left</p>
</article>`;
}

/** Keep the company card accurate when simulating stale paying-group totals. */
function spendingPage(state: SpendingFixtureState): string {
  const groupAmounts = state.observations.visibleGroupAmounts ?? state;
  const groupCard = moneyCard(`Paying group · ${groupId}`, groupAmounts);
  const companyCard = moneyCard('This month', state);
  return `
<button>Edit limits</button>
<form>
  <label>Apply limits to <select><option value="paying_group">Paying group</option></select></label>
  <select id="budget-id"><option value="${groupId}">Budget journey</option></select>
  <label>Monthly limit (EUR) <input name="monthly"></label>
  <button>Save budget</button>
</form>
<p role="status"></p>
${companyCard}
${groupCard}
<script>
  async function saveBudget(event) {
    event.preventDefault();
    const amount = document.querySelector('input[name=monthly]').value;
    await fetch('/api/org/models', { method: 'POST', body: amount });
    document.querySelector('[role=status]').textContent = 'Budget saved';
  }
  document.querySelector('form').addEventListener('submit', saveBudget);
</script>`;
}

type SpendingCardAmounts = { monthCents: number; ceilingCents: number };

type DriverObservations = {
  chargedCents: number;
  spendingIncreaseCents: number;
  visibleGroupAmounts?: SpendingCardAmounts;
  spendingAtLoweredCeiling?: boolean;
  providerRequestAfterRefusal?: boolean;
};

function mockApiResponse(body: unknown): APIResponse {
  function status() {
    return 200;
  }
  async function json() {
    return body;
  }
  return { status, json } as APIResponse;
}

type SpendingFixtureState = {
  observations: DriverObservations;
  providerRequests: number;
  monthCents: number;
  ceilingCents: number;
  sequence: number;
  conversationId: string;
  paidPrompt: string;
};

function budgetBody(state: SpendingFixtureState) {
  const { monthCents, ceilingCents, sequence } = state;
  const totals = { todayCents: monthCents, monthCents, reservedCents: 0, ceilingCents };
  const group = { scope: 'paying_group', scopeId: groupId, ...totals };
  const budget = { ...totals, sequence, defaultPayingGroupId: groupId, periodStart: null,
    dailyCeilingCents: 500, ceilings: [group] };
  return { budget };
}

function memberHistoryRow(conversationId: string) {
  return { id: auditId, conversationId, requesterId: memberId, turnId: 'paid-turn',
    requestId: 'paid-request', permitId: 'paid-permit', contextDigest: 'a'.repeat(64),
    decision: 'allow', outcome: 'success', records: [] };
}

function directJourneyRequests(state: SpendingFixtureState) {
  async function get(url: string): Promise<APIResponse> {
    const { pathname } = new URL(url);
    const conversationPath = `/api/conversations/${state.conversationId}`;
    if (pathname.includes('/changes/')) {
      return mockApiResponse({ projection: { content: 'current', iam: 'current' } });
    }
    if (pathname === `/api/assistants/${assistantId}`) {
      const row = { assistantId, status: 'ready', canStartSession: true };
      return mockApiResponse({ rows: [row] });
    }
    if (pathname === '/api/org/models') {
      return mockApiResponse(budgetBody(state));
    }
    if (pathname === `${conversationPath}/messages`) {
      const row = { id: 'paid-turn', position: 1, type: 'message.posted',
        time: '2026-12-13T00:00:00Z', data: { text: state.paidPrompt } };
      return mockApiResponse({ rows: [row], position: 1, generation: 1, computerState: 'ready' });
    }
    const memberRow = memberHistoryRow(state.conversationId);
    if (pathname === `${conversationPath}/history`) {
      return mockApiResponse({ rows: [memberRow] });
    }
    assert.equal(pathname, '/api/org/history');
    const row = { ...memberRow, reservedCents: 0, settledCents: state.observations.chargedCents };
    return mockApiResponse({ rows: [row] });
  }

  async function post(url: string, options?: { data?: unknown }): Promise<APIResponse> {
    const { pathname } = new URL(url);
    if (pathname === '/api/conversations') {
      const session = options?.data as { conversationId: string };
      state.conversationId = session.conversationId;
    } else {
      const setup = ['/api/groups', `/api/groups/${groupId}`, '/api/assistants'];
      assert(setup.includes(pathname), `Unexpected setup request to ${pathname}`);
    }
    return mockApiResponse({});
  }

  return { get, post };
}

function routeJourneyPages(state: SpendingFixtureState) {
  async function sendChat(route: Route): Promise<void> {
    const paid = state.monthCents < state.ceilingCents;
    if (paid) {
      state.paidPrompt = route.request().postData() ?? '';
      state.monthCents += state.observations.spendingIncreaseCents;
      state.providerRequests++;
    } else if (state.observations.providerRequestAfterRefusal) {
      state.providerRequests++;
    }
    await route.fulfill({ json: { paid } });
  }

  async function saveCeiling(route: Route): Promise<void> {
    const amount = route.request().postData();
    assert(amount && /^\d+\.\d{2}$/u.test(amount));
    state.ceilingCents = Number(amount.replace('.', ''));
    state.sequence++;
    if (state.observations.spendingAtLoweredCeiling && state.ceilingCents < state.monthCents) {
      state.monthCents = state.ceilingCents;
    }
    await route.fulfill({ json: budgetBody(state) });
  }

  async function servePage(route: Route): Promise<void> {
    const contentType = 'text/html; charset=utf-8';
    const location = new URL(route.request().url());
    assert.equal(location.origin, origin);
    if (location.pathname === '/fixture/chat') {
      await sendChat(route);
    } else if (location.pathname === '/api/org/models') {
      await saveCeiling(route);
    } else if (location.pathname.startsWith('/api/org/history')) {
      await route.fulfill({ json: {} });
    } else if (location.pathname === '/org/history') {
      await route.fulfill({ contentType, body: history });
    } else if (location.pathname === '/workspace') {
      await route.fulfill({ contentType, body: workspace });
    } else {
      assert.equal(location.pathname, '/org/spending');
      await route.fulfill({ contentType, body: spendingPage(state) });
    }
  }

  return servePage;
}

function createSpendingFixture(observations: DriverObservations) {
  const state: SpendingFixtureState = { observations, providerRequests: 5, monthCents: 7,
    ceilingCents: 500, sequence: 1, conversationId: '', paidPrompt: '' };
  const direct = directJourneyRequests(state);
  const servePage = routeJourneyPages(state);
  async function readRequestCount(): Promise<number> {
    return state.providerRequests;
  }
  return { ...direct, servePage, readRequestCount };
}

async function runDriver(context: TestContext, observations: DriverObservations) {
  const fixture = createSpendingFixture(observations);
  const browser = await chromium.launch({ headless: true });
  try {
    const session = await browser.newContext();
    session.setDefaultTimeout(2000);
    context.mock.method(session.request, 'get', fixture.get);
    context.mock.method(session.request, 'post', fixture.post);
    await session.route('**/*', fixture.servePage);
    const owner = await session.newPage();
    const admin = await session.newPage();
    const member = await session.newPage();
    async function capture(): Promise<void> {}
    function step(): void {}
    const journey = { owner, admin, member, memberId, origin, capture, step,
      readRequestCount: fixture.readRequestCount };
    return await chargedBudgetJourney(journey);
  } finally {
    await browser.close();
  }
}

const driverTimeout = { timeout: 15_000 };

async function rejectsDriverTariff(context: TestContext): Promise<void> {
  const actual = runDriver(context, { chargedCents: 2, spendingIncreaseCents: 2 });
  await assert.rejects(actual, /qualification tariff must charge 1 cent/u);
}

test('the charged budget journey rejects a different qualification tariff',
  driverTimeout, rejectsDriverTariff);

const expectedObservations = { chargedCents: 1, spendingIncreaseCents: 1 };

const misleadingAmounts = [
  { label: 'the ceiling', monthCents: 7, ceilingCents: 8 },
  { label: 'the amount left', monthCents: 7, ceilingCents: 15 },
  { label: 'another card', monthCents: 7, ceilingCents: 500 },
];
for (const { label, monthCents, ceilingCents } of misleadingAmounts) {
  async function rejectsMisleadingAmount(context: TestContext): Promise<void> {
    const visibleGroupAmounts = { monthCents, ceilingCents };
    const actual = runDriver(context, { ...expectedObservations, visibleGroupAmounts });
    await assert.rejects(actual, /waiting for .*€0\.08 of €5\.00 spent/u);
  }

  test(`the charged budget journey rejects a matching amount in ${label}`,
    driverTimeout, rejectsMisleadingAmount);
}

async function rejectsDriverSpending(context: TestContext): Promise<void> {
  const actual = runDriver(context, { ...expectedObservations, spendingIncreaseCents: 2 });
  await assert.rejects(actual, /Spending shows this turn’s charge/u);
}

test('the charged budget journey rejects a Spending increase that disagrees with Change history',
  driverTimeout, rejectsDriverSpending);

async function rejectsDriverLoweredCeiling(context: TestContext): Promise<void> {
  const actual = runDriver(context, { ...expectedObservations, spendingAtLoweredCeiling: true });
  await assert.rejects(actual, /The saved ceiling is below recorded spending/u);
}

test('the charged budget journey requires spending to be strictly above the saved lowered ceiling',
  driverTimeout, rejectsDriverLoweredCeiling);

async function rejectsDriverUnexpectedRequest(context: TestContext): Promise<void> {
  const actual = runDriver(context, { ...expectedObservations, providerRequestAfterRefusal: true });
  await assert.rejects(actual, /The refused call did not reach the stand-in/u);
}

test('the charged budget journey rejects a provider request after the chat refusal',
  driverTimeout, rejectsDriverUnexpectedRequest);

async function acceptsDriverEvidence(context: TestContext): Promise<void> {
  const outcomes = await runDriver(context, expectedObservations);
  const [desktop, mobile] = outcomes;
  assert(desktop && mobile);
  assert.equal(outcomes.length, 2);
  assert.deepEqual([desktop.width, mobile.width], [1280, 390]);
  assert.deepEqual([desktop.result, mobile.result], ['PASS', 'PASS']);
  assert.deepEqual([desktop.spentCents, mobile.spentCents], [8, 9]);
  assert.deepEqual([desktop.requestsAfterRefusal, mobile.requestsAfterRefusal], [6, 7]);
}

test('the charged budget journey reports both widths when spending and refusal agree',
  driverTimeout, acceptsDriverEvidence);
