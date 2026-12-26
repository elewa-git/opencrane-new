import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { Page } from 'playwright';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { uploadPdf } from '../../tests/fixtures/files/src/upload-pdf.ts';
import { root } from './config.ts';
import type { BeforePageNavigation } from './browser-signin.ts';

async function draft(page: Page, origin: string) {
  page.setDefaultTimeout(120_000);
  await page.goto(`${origin}/workspace`);
  await page.getByRole('textbox', { name: 'Message your agent' }).waitFor();
  await page.keyboard.press('Control+n');
  await page.getByText('Draft', { exact: true }).waitFor();
}

export async function sendForReply(page: Page, prompt: string) {
  const loadedHistory = page.locator('.transcript[aria-busy="false"]');
  await loadedHistory.waitFor({ state: 'attached' });
  const replies = page.getByRole('article', { name: 'Agent reply', exact: true });
  const previousReplyCount = await replies.count();
  const composer = page.getByRole('textbox', { name: 'Message your agent' });
  await composer.fill(prompt);
  await composer.press('Enter');
  // Keep the new reply's position so an earlier answer cannot satisfy this send or reload.
  return replies.nth(previousReplyCount);
}

export async function answer(page: Page, prompt: string, facts: RegExp[],
  beforeNavigate?: BeforePageNavigation) {
  const reply = await sendForReply(page, prompt);
  const completedOptions = { hasText: /^\s*Done\s*$/u };
  const completed = reply.locator('.turn-status', completedOptions);
  await completed.waitFor();
  const text = await reply.locator('.prose').innerText();
  for (const fact of facts) assert(fact.test(text), 'The real reply must contain the expected fact');
  await beforeNavigate?.(page);
  await page.reload();
  await completed.waitFor();
  assert.equal(await reply.locator('.prose').innerText(), text, 'Reload keeps the answer');
}

export async function stop(page: Page,
  prompt = 'Write a long numbered list of 200 European cities and describe each one.') {
  const reply = await sendForReply(page, prompt);
  const prose = reply.locator('.prose');
  const receivedTextOptions = { hasText: /[a-z]/iu };
  const receivedText = prose.filter(receivedTextOptions);
  await receivedText.waitFor();
  const stopButtonOptions = { name: 'Stop', exact: true };
  const stopButton = reply.getByRole('button', stopButtonOptions);
  await stopButton.click();
  const stoppedOptions = { hasText: /^\s*Stopped · partial reply kept\s*$/u };
  const stopped = reply.locator('.turn-status', stoppedOptions);
  await stopped.waitFor();
  const partial = await reply.locator('.prose').innerText();
  assert(partial.length > 0, 'Stop keeps received text');
  await page.reload();
  await stopped.waitFor();
  assert.equal(await reply.locator('.prose').innerText(), partial);
}

async function supplier(page: Page, origin: string) {
  await draft(page, origin);
  await page.getByRole('button', { name: 'Attach', exact: true }).click();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload from computer', exact: true }).click();
  const chooser = await choosing;
  const buffer = uploadPdf('EUR 1234.56; due 17 November 2026');
  const upload = { name: 'supplier.pdf', mimeType: 'application/pdf', buffer };
  await chooser.setFiles(upload);
  await page.locator('.upload-status').filter({ hasText: 'Ready' }).waitFor();
  await answer(page, 'Read the attached supplier quote. What is the total in euros and the ' +
    'delivery date? Reply in one plain sentence. Do not use tools.',
  [/1[,. ]?234[,.]56/u, /17/u, /November|11/u, /2026/u]);
}

export async function realMemberJourney(member: Page, origin: string) {
  const outcomes: Array<{ check: string; result: string }> = [];
  let check = 'later member through the default';
  try {
    await draft(member, origin);
    await answer(member, 'What is the capital of France? One plain sentence. Do not use tools.',
      [/\bParis\b/iu]);
    outcomes.push({ check, result: 'PASS' });
    check = 'scanned supplier PDF total and delivery date';
    await supplier(member, origin);
    outcomes.push({ check, result: 'PASS' });
  } catch {
    outcomes.push({ check, result: 'FAIL' });
  }
  return outcomes;
}

export async function realModelJourney(owner: Page, member: Page, origin: string,
  store: EventStore, silo: string) {
  const outcomes: Array<{ check: string; result: string }> = [];
  let check = 'owner streamed reply and reload';
  try {
    await draft(owner, origin);
    await answer(owner, 'What is 19 multiplied by 23? Explain the calculation in three sentences. ' +
      'Do not use tools.',
      [/\b437\b/u]);
    outcomes.push({ check, result: 'PASS' });
    check = 'Stop and reload';
    try {
      await stop(owner);
      outcomes.push({ check, result: 'PASS' });
    } catch {
      outcomes.push({ check, result: 'FAIL' });
    }
    const memberOutcomes = await realMemberJourney(member, origin);
    outcomes.push(...memberOutcomes);
  } catch {
    outcomes.push({ check, result: 'FAIL' });
    throw new Error(`Real journey failed: ${check}`);
  } finally {
    const spending = new Map<string, { turnId: string | null; reservedCents: number; chargedCents: number | null }>();
    for await (const row of store.readStream(`budget-${silo}`)) {
      const data = row.event.data as Record<string, unknown>;
      const id = String(data['reservationId']);
      if (row.event.type === 'budget.reserved') {
        const call = data['modelCall'] as { turnId?: string } | undefined;
        spending.set(id, { turnId: call?.turnId ?? null,
          reservedCents: Number(data['amountCents']), chargedCents: null });
      }
      if (row.event.type === 'budget.settled') {
        const reservation = spending.get(id);
        if (reservation && data['outcome'] !== 'unknown') {
          reservation.chargedCents = Number(data['settledCents']);
        }
      }
    }
    const commit = await promisify(execFile)('git', ['rev-parse', 'HEAD'], { cwd: root });
    const receipt = { sha: commit.stdout.trim(), outcomes, reservations: [...spending.entries()] };
    const folder = `${root}/docs/process/demo-real-model`;
    await mkdir(folder, { recursive: true });
    await writeFile(`${folder}/live.json`, JSON.stringify(receipt, null, 2) + '\n');
  }
  for (const outcome of outcomes) {
    if (outcome.result !== 'PASS') throw new Error(`Real journey failed: ${outcome.check}`);
  }
  console.log('PASS real replies: streaming, reload, Stop, later member and supplier PDF');
}
