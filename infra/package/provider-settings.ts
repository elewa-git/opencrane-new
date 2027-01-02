import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import type { Locator, Page, Response } from 'playwright';
import { z } from 'zod';
import { providerBindingPositionsSchema } from '@opencrane/protocol-models-chat-default/setup';

import { readJourneyApi } from '../dev-stack/browser-api.ts';
import { waitForSeededDefault } from '../dev-stack/provider-default.ts';

const verificationFacts = {
  'Check provider reachability': 'reachable',
  'Run priced test': 'modelAnswer',
} as const;
type VerificationAction = keyof typeof verificationFacts;
type VerificationOutcome = 'pass' | 'fail';
const factFields = { outcome: z.string() };
const factSchema = z.object(factFields);
const verificationFields = {
  reachable: factSchema.optional(),
  modelAnswer: factSchema.optional(),
};
const verificationRow = z.object(verificationFields);
const statusFields = { rows: z.array(verificationRow) };
const verificationStatus = z.object(statusFields);

export function providerSetup(page: Page): Locator {
  const options = { name: 'Connect a provider', exact: true };
  return page.getByRole('dialog', options);
}

export async function checkProviderStatus(page: Page): Promise<void> {
  const setup = providerSetup(page);
  const options = { name: 'Check status', exact: true };
  const check = setup.getByRole('button', options);
  if (await check.isVisible()) {
    await check.click();
  }
}

export async function verifyProvider(
  page: Page, providerUrl: string, action: VerificationAction, outcome: VerificationOutcome,
): Promise<void> {
  const setup = providerSetup(page);
  const options = { name: action, exact: true };
  const submit = setup.getByRole('button', options);
  const verificationUrl = `${providerUrl}/verify`;
  function isSubmission(response: Response): boolean {
    if (response.url() !== verificationUrl) {
      return false;
    }
    const request = response.request();
    return request.method() === 'POST';
  }
  // Start the command with the click. Wait for its reply before checking the saved outcome.
  const submitted = page.waitForResponse(isSubmission);
  const [response] = await Promise.all([submitted, submit.click()]);
  assert.equal(response.status(), 200, 'Provider verification submission failed');
  await waitForVerificationFact(page, providerUrl, verificationFacts[action], outcome);
  await checkProviderStatus(page);
}

/** Wait for the provider check to record its outcome before advancing setup. */
async function waitForVerificationFact(
  page: Page, providerUrl: string, fact: 'reachable' | 'modelAnswer', outcome: VerificationOutcome,
): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const response = await readJourneyApi(page, providerUrl);
    assert.equal(response.status(), 200, 'Provider status read failed');
    const result = verificationStatus.parse(await response.json());
    if (result.rows[0]?.[fact]?.outcome === outcome) {
      return;
    }
    await delay(100);
  }
  throw new Error('Provider verification did not reach the expected terminal outcome');
}

export async function finishSelectingProviderModels(page: Page): Promise<void> {
  await waitForProviderStep(page, 'Step 5 of 6 · Access');
}

/** Select the chat model only after the worker saves the first default. */
export async function selectChatDefault(page: Page, origin: string, providerId: string,
  model: string): Promise<Locator> {
  const bindingUrl = `${origin}/api/org/providers/${encodeURIComponent(providerId)}/bindings`;
  /** A busy service may catch up. A malformed position can never authorise a click. */
  async function readBindings() {
    const response = await readJourneyApi(page, bindingUrl);
    if (response.status() === 503) return undefined;
    assert.equal(response.status(), 200, 'Provider bindings are readable');
    const result = providerBindingPositionsSchema.safeParse(await response.json());
    if (!result.success)
      throw new Error('Invalid provider binding positions');
    return result.data;
  }
  // Wait for the saved automatic selection before clicking the one explicit selection.
  await waitForSeededDefault(readBindings);
  const chat = page.getByRole('region', { name: 'Member chat setup' });
  await chat.getByLabel('Chat model').selectOption(model);
  await chat.getByRole('button', { name: 'Select chat default', exact: true }).click();
  const recorded = 'Chat default saved.';
  await chat.getByText(recorded, { exact: true }).waitFor();
  return chat;
}

export async function createProviderConnection(page: Page, name: string): Promise<void> {
  const actions = page.locator('.page-actions');
  const connectOptions = { name: 'Connect a provider', exact: true };
  const connect = actions.getByRole('button', connectOptions);
  await connect.click();
  const setup = providerSetup(page);
  const nameOptions = { exact: true };
  const nameField = setup.getByLabel('Connection name Required', nameOptions);
  await nameField.fill(name);
  const nextOptions = { name: 'Next', exact: true };
  const next = setup.getByRole('button', nextOptions);
  await next.click();
  await waitForProviderStep(page, 'Step 2 of 6 · Key');
}

async function waitForProviderStep(page: Page, title: string): Promise<void> {
  const setup = providerSetup(page);
  const headingOptions = { name: title, exact: true };
  const nextStep = setup.getByRole('heading', headingOptions);
  const statusOptions = { name: 'Check status', exact: true };
  const statusButton = setup.getByRole('button', statusOptions);
  const enabledButtons = setup.locator('button:enabled');
  const check = statusButton.and(enabledButtons);
  const progress = nextStep.or(check);
  const deadline = Date.now() + 30_000;
  // Read the pending change through the control offered to the person; never resend it.
  while (Date.now() < deadline) {
    await progress.waitFor();
    if (await nextStep.isVisible()) {
      return;
    }
    // Keep the heading as a harmless click target if advancement removes Check status
    // while Playwright moves to it. Waiting only for the old button would miss that step.
    await progress.click();
  }
  throw new Error('Provider setup did not reach the next step');
}

export async function enterProviderKey(page: Page, credential: string): Promise<void> {
  const setup = providerSetup(page);
  const headingOptions = { name: 'Step 2 of 6 · Key', exact: true };
  const heading = setup.getByRole('heading', headingOptions);
  await heading.waitFor();
  const fieldOptions = { exact: true };
  const field = setup.getByLabel('API key Required', fieldOptions);
  await field.fill(credential);
}

export async function saveProviderKey(page: Page, credential: string): Promise<void> {
  await enterProviderKey(page, credential);
  const setup = providerSetup(page);
  const options = { name: 'Save key', exact: true };
  const save = setup.getByRole('button', options);
  await save.click();
  await waitForProviderStep(page, 'Step 3 of 6 · Verify');
}
