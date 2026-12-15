import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { readJourneyApi } from './browser-api.ts';

/**
 * Finish a new member’s welcome through the browser and wait for the saved result. Reject an
 * unexpected partial setup.
 */
export async function completePersonalWelcome(page: Page, origin: string): Promise<void> {
  const response = await readJourneyApi(page, `${origin}/api/onboarding/welcome`);
  assert.equal(response.status(), 200);
  const welcome = await response.json() as { status: string };
  if (welcome.status === 'completed') {
    return;
  }
  assert.equal(welcome.status, 'not_started', 'Start with an empty or completed welcome');
  await approvePersona(page);
  await page.goto(`${origin}/welcome`);
  await finishSavedWelcome(page);
}

/** Finish the welcome already open on the page and wait for the saved answer. */
export async function finishSavedWelcome(page: Page): Promise<void> {
  const startOptions = { name: 'Continue with your assistant', exact: true };
  const start = page.getByRole('button', startOptions);
  await start.click();
  const answerOptions = { name: 'Your answer', exact: true };
  const answer = page.getByRole('textbox', answerOptions);
  await answer.fill('Help me prepare clear documents this week.');
  const sendOptions = { name: 'Send answer', exact: true };
  const send = page.getByRole('button', sendOptions);
  await send.click();
  const completedOptions = { exact: true };
  const completed = page.getByText('Your welcome is saved and read-only.', completedOptions);
  await completed.waitFor();
}

/** Save and approve a persona so the member can continue to their welcome. */
export async function approvePersona(page: Page): Promise<void> {
  const origin = new URL(page.url()).origin;
  await page.goto(`${origin}/welcome/survey`);
  const name = page.locator('#survey-name');
  await name.fill('Sam');
  const continueButtonOptions = { name: 'Continue', exact: true };
  const continueButton = page.getByRole('button', continueButtonOptions);
  await continueButton.click();
  const work = page.locator('#survey-work');
  await work.fill('I prepare clear presentations.');
  await continueButton.click();
  const warmOptions = { name: 'Warm', exact: true };
  const warm = page.getByRole('radio', warmOptions);
  await warm.click();
  const briefOptions = { name: 'Brief', exact: true };
  const brief = page.getByRole('radio', briefOptions);
  await brief.click();
  await continueButton.click();
  const draftDocumentsOptions = { name: 'Draft documents', exact: true };
  const draftDocuments = page.getByRole('button', draftDocumentsOptions);
  await draftDocuments.click();
  const reviewOptions = { name: 'Review persona', exact: true };
  const review = page.getByRole('button', reviewOptions);
  await review.click();
  const savedPersonaOptions = { name: 'Review saved persona', exact: true };
  const savedPersona = page.getByRole('link', savedPersonaOptions);
  await savedPersona.click();
  const editOptions = { name: 'Edit', exact: true };
  const edit = page.getByRole('button', editOptions);
  await edit.click();
  const persona = 'Your name is Aster. Be clear, honest and useful. '
    + 'Use your name in introductions and in the files you make.';
  const personaFieldOptions = { name: 'Persona', exact: true };
  const personaField = page.getByRole('textbox', personaFieldOptions);
  await personaField.fill(persona);
  const saveOptions = { name: 'Save as new revision', exact: true };
  const save = page.getByRole('button', saveOptions);
  await save.click();
  const approveOptions = { name: 'Approve this version', exact: true };
  const approve = page.getByRole('button', approveOptions);
  await approve.click();
  const approvedOptions = { exact: true };
  const approved = page.getByText('Approved revision r2', approvedOptions);
  await approved.waitFor();
}

/**
 * Let a colleague enter the workspace without personal setup. Confirm that the survey skip
 * was saved before starting chat checks. Stop if the account is in any other welcome step.
 */
export async function prepareColleagueWorkspace(page: Page, origin: string): Promise<void> {
  const destination = await readColleagueEntry(page, origin);
  if (destination === 'workspace') {
    return;
  }
  assert(destination === 'survey', 'The colleague must need the survey or have workspace access');

  await page.goto(`${origin}/welcome/survey`);
  const skipOptions = { name: 'Skip welcome setup', exact: true };
  const skip = page.getByRole('button', skipOptions);
  await skip.click();
  await page.waitForURL(`${origin}/workspace`);

  const savedDestination = await readColleagueEntry(page, origin);
  assert(savedDestination === 'workspace', 'The colleague must have saved workspace access');
}

/** Read a colleague’s welcome destination through their authenticated browser session. */
async function readColleagueEntry(page: Page, origin: string): Promise<unknown> {
  const response = await readJourneyApi(page, `${origin}/api/onboarding/entry`);
  assert.equal(response.status(), 200, 'The colleague’s welcome entry must be readable');
  const entry: unknown = await response.json();
  assert(entry !== null && typeof entry === 'object' && 'next' in entry,
    'The colleague’s welcome entry must include a destination');
  return entry.next;
}
