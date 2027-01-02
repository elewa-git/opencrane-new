/** @file Verify the approval journey against the decision and single use saved in the silo. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright';
import { z } from 'zod';
import { computerCredentials } from '@opencrane/auth-computers/credentials';
import { tokenIssuer } from '@opencrane/auth-tokens';
import { grantStream, type memberAuthorisation } from '@opencrane/authz/members';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { approvalUsedDataSchema } from '@opencrane/events-tools-approvals/decision';
import { providerTurnAdmission } from '@opencrane/models-providers-turns';
import { history } from '@opencrane/event-store/event-history';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { directory, readEnv } from './config.ts';
import { approvalToolBody, issueApprovalComputer, prepareApprovalTool,
  type ApprovalJourneyIdentity } from './approval-tool.ts';
import { createStageBCollector } from './stage-b-collector.ts';
import { readStageBQuote } from './stage-b-readback.ts';
import { stopApprovalTurn } from './approval-stop.ts';
import { nativeApprovalTurn } from './approval-native.ts';
import { approvalTerminal, approvedAndUnused, captureApprovalState, decideJourneyApproval }
  from './approval-cards.ts';
import { seedApprovalHistory } from './approval-history.ts';

type Append = (type: string, subject: string, data: Record<string, unknown>, source?: string) => Promise<void>;

function isRecordedDecision(row: StoredEvent) {
  return row.event.type === 'decision.recorded';
}

function isApprovalUse(row: StoredEvent) {
  return row.event.type === 'approval.used';
}

async function requireSingleApprovalUse(store: EventStore, silo: string, approvalId: string,
  turnId: string, callId: string) {
  // Remote tools receive the call body. The saved use links to the internal permit.
  const approvals = await history(store, `approval-${approvalId}`, silo);
  const uses = approvals.filter(isApprovalUse);
  assert.equal(uses.length, 1, 'The approval has exactly one saved use');
  const use = approvalUsedDataSchema.parse(uses[0]!.event.data);
  assert.equal(use.approvalId, approvalId);
  const audit = await history(store, `decision-${use.permitId}`, silo);
  const recorded = audit.find(isRecordedDecision);
  assert(recorded, 'The used permit has a saved decision');
  const decision = decisionRecordedDataSchema.parse(recorded.event.data);
  assert.equal(decision.outcome, 'allow');
  assert.equal(decision.reason, 'approval_used');
  assert.equal(decision.requestId, use.permitId);
  assert.equal(decision.permitId, use.permitId);
  assert.equal(decision.turnId, turnId);
  assert.equal(decision.callId, callId);
  assert.equal(recorded.event.correlation.approval, approvalId);
}

async function recordedApprovalCalls() {
  const text = await readFile(`${directory}/demo-calls.jsonl`, 'utf8');
  const rows = text.trim() ? text.trim().split('\n') : [];
  function parseRow(row: string) {
    return z.object({ body: z.string() }).parse(JSON.parse(row));
  }
  return rows.map(parseRow);
}

async function captureApprovalFailure(page: Page, width: number, error: unknown) {
  const addresses = page.getByText(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu);
  const screenshotPath = `${directory}/approval-failure-${width}.png`;
  await page.screenshot({ path: screenshotPath, fullPage: true, mask: [addresses] });
  const approvalCards = page.locator('oc-approval-cards');
  const approvalSnapshot = await approvalCards.ariaSnapshot();
  const report = `${String(error)}\n\n${approvalSnapshot}`;
  await writeFile(`${directory}/approval-failure-${width}.txt`, report, { mode: 0o600 });
}

/** Script approval requests; check browser decisions, gateway effects and a normal chat Stop. */
export async function approvalJourney(ownerPage: Page, pages: Page[], store: EventStore,
  auth: ReturnType<typeof memberAuthorisation>, append: Append,
  input: ApprovalJourneyIdentity) {
  const settings = await readEnv('settings');
  const budget = await history(store, `budget-${input.silo}`, input.silo);
  const { defaultPayingGroupId } = z.object({ defaultPayingGroupId: z.string().min(1) }).parse(
    budget.findLast(row => row.event.type === 'budget.ceiling_set' &&
      z.object({ defaultPayingGroupId: z.string() }).safeParse(row.event.data).success)?.event.data);
  const tokens = await tokenIssuer({ privateKeyPath: `${directory}/token-signing-key.pem`, issuer: `${input.origin}/` });
  const until = async (check: () => Promise<boolean>) => {
    const deadline = Date.now() + 90_000;
    while (!await check()) { assert(Date.now() < deadline, 'Approval journey timeout'); await delay(100); }
  };
  const conversationId = randomUUID();
  const firstPage = pages[0]!;
  const response = await firstPage.request.post(`${input.origin}/api/conversations`,
    { headers: { origin: input.origin },
      data: { id: randomUUID(), conversationId, assistantId: input.assistantId } });
  assert.equal(response.status(), 200, 'Requester creates the conversation');
  await until(async () => (await auth.conversation(input.requesterId, conversationId, 'post')).allowed);
  await seedApprovalChat(store, input.silo, conversationId, input.assistantId);
  const admission = await providerTurnAdmission(store, input.silo, input.assistantId,
    performance.now() + 10_000);
  assert.equal(admission.choice?.state, 'active');
  assert(admission.choice);
  const provider = { providerId: admission.choice.providerId,
    bindingSequence: admission.choice.bindingSequence, model: admission.choice.model };
  const toolInput = { ownerPage, store, silo: input.silo, origin: input.origin };
  const { serverId, connectionId, revision } = await prepareApprovalTool(toolInput);
  const gateway = `http://127.0.0.1:${settings['MODEL_GATEWAY_PORT']}`;
  const toolUrl = `${gateway}/mcp/${serverId}/${connectionId}`;
  const collector = createStageBCollector(`${directory}/approval-readback`);
  for (const [granteeId, granteeKind] of [[input.requesterId, 'member'], [input.assistantId, 'assistant']]) {
    await append('grant.given', grantStream('mcp_server', serverId), { resourceType: 'mcp_server', resourceId: serverId, granteeId, granteeKind, grantedBy: 'zitadel-owner' });
  }
  const grants = await history(store, grantStream('mcp_server', serverId), input.silo);
  await until(async () => (await Promise.all(grants.map(row => auth.applied(row.event.id)))).every(Boolean));
  await until(async () => (await Promise.all([
    auth.use('person', input.requesterId, 'mcp_server', serverId), auth.use('assistant', input.assistantId, 'mcp_server', serverId),
  ])).every(result => result.allowed));
  await mkdir('docs/process/work-bug-1148-s1', { recursive: true });
  for (const page of pages) {
    const width = page.viewportSize()!.width;
    const nativeBefore = (await recordedApprovalCalls()).length;
    const nativeInput = { origin: input.origin, conversationId,
      expectedEffectCount: nativeBefore + 1 };
    await nativeApprovalTurn(page, nativeInput);
    assert.equal((await recordedApprovalCalls()).length, nativeBefore + 1,
      'The native approved tool call has exactly one upstream effect');
    const nativeQuote = await readStageBQuote(collector, `${directory}/stage-b-demo.sock`,
      revision, `native-${width}`);
    assert.equal(nativeQuote.value.effectCount, nativeBefore + 1);
    assert.equal(nativeQuote.value.slot, 'afternoon');
    const turnId = randomUUID();
    await append('agent.turn_started', `conversation-${conversationId}`, { conversationId, turnId, assistantId: input.assistantId });
    await append('computer.turn_started', `computer-${input.assistantId}`, { assistantId: input.assistantId, computerId: input.computerId, requesterId: input.requesterId, conversationId, turnId, threadId: conversationId, task: 'chat_turn', payingGroupId: defaultPayingGroupId, ...provider }, 'opencrane-server');
    try {
      const computer = await issueApprovalComputer(store, tokens, input);
      const callId = `approval-${width}`;
      function body(slot: 'morning' | 'afternoon') {
        return approvalToolBody({ threadId: conversationId, callId, slot });
      }
      const call = async (slot: 'morning' | 'afternoon') => {
        const turn = await computerCredentials(store, tokens, input.silo).turn({ ...input, conversationId, turnId, threadId: conversationId, task: 'chat_turn', ...provider });
        const result = await fetch(toolUrl, { method: 'POST',
          headers: { authorization: `Bearer ${computer.value}`, 'x-turn-token': turn.value, 'session-id': conversationId,
            'content-type': 'application/json', 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'change_delivery_slot' }, body: body(slot) });
        await result.arrayBuffer(); return result.status;
      };
      const before = (await recordedApprovalCalls()).length;
      const beforeQuote = await readStageBQuote(collector, `${directory}/stage-b-demo.sock`,
        revision, `before-${width}`);
      assert.equal(beforeQuote.value.effectCount, before);
      await page.goto(`${input.origin}/workspace?conversation=${conversationId}`);
      assert.equal(await call('afternoon'), 403, 'Ask refuses before forwarding');
      const requested = page.getByRole('region', { name: 'Approval needed', exact: true });
      await requested.waitFor();
      const approvalId = await requested.getAttribute('data-approval');
      assert(approvalId);
      assert((await requested.locator('.approval-ledger').innerText()).includes('DEMO-001'));
      assert.equal((await recordedApprovalCalls()).length, before, 'Ask has zero upstream effects');
      await page.reload(); await requested.waitFor();
      await page.evaluate('document.fonts.ready');
      assert(await requested.evaluate(element => element.scrollWidth <= element.clientWidth), 'Card fits viewport');
      await captureApprovalState(page, 'requested');
      const approveAttempts = await decideJourneyApproval(page, requested, 'Approve',
        approvedAndUnused);
      const approved = approvalTerminal(page, approvalId, approvedAndUnused);
      await page.reload(); await approved.waitFor();
      await captureApprovalState(page, 'approved');
      assert.equal(await call('afternoon'), 200);
      assert.equal(await call('afternoon'), 403, 'Second retry refused');
      const recorded = await recordedApprovalCalls();
      const afterQuote = await readStageBQuote(collector, `${directory}/stage-b-demo.sock`,
        revision, `after-${width}`);
      assert.equal(afterQuote.value.effectCount, before + 1);
      assert.equal(afterQuote.value.slot, 'afternoon');
      assert.equal(recorded.length, before + 1, 'Exactly one upstream call');
      assert.equal(recorded.at(-1)!.body, body('afternoon'), 'Approved bytes forwarded unchanged');
      await page.reload();
      await approvalTerminal(page, approvalId, /Approved by you.*used once/).waitFor();
      await captureApprovalState(page, 'used');
      assert.equal(await call('morning'), 403);
      await requested.waitFor();
      const deniedId = await requested.getAttribute('data-approval');
      assert(deniedId);
      const denyAttempts = await decideJourneyApproval(page, requested, 'Deny', /Denied by you/);
      assert.equal(await call('morning'), 403, 'Denied call refused');
      assert.equal((await recordedApprovalCalls()).length, before + 1, 'Denial has zero upstream effects');
      await page.reload();
      await approvalTerminal(page, deniedId, /Denied by you/).waitFor();
      await approvalTerminal(page, approvalId, /Approved by you.*used once/).waitFor();
      assert.equal(await page.getByRole('button', { name: /^Allow once:/ }).count(), 0);
      await captureApprovalState(page, 'denied');
      await requireSingleApprovalUse(store, input.silo, approvalId, turnId, callId);
      console.log(`PASS approvals ${width}px after 500 saved messages: Ask → live 8g card → requester approval → exactly one recorded upstream call; second retry and denial refused; requested/approved/used/denied restored after reload; decision submissions approve=${approveAttempts}, deny=${denyAttempts}`);
    } catch (error) {
      // Capture the card before cleanup closes the turn and leaves the conversation.
      await captureApprovalFailure(page, width, error);
      throw error;
    } finally {
      await append('agent.turn_completed', `conversation-${conversationId}`, { conversationId, turnId });
      await append('computer.turn_closed', `computer-${input.assistantId}`, { assistantId: input.assistantId, computerId: input.computerId, requesterId: input.requesterId, conversationId, turnId, threadId: conversationId, task: 'chat_turn', status: 'completed' }, 'opencrane-server');
      await page.goto(input.origin); // Stop this viewport's polling before the next journey.
    }
    const beforeStop = (await recordedApprovalCalls()).length;
    await stopApprovalTurn(page, store, tokens, { ...input, toolUrl, conversationId });
    assert.equal((await recordedApprovalCalls()).length, beforeStop,
      'Stop and the refused call have zero upstream effects');
    const stoppedQuote = await readStageBQuote(collector, `${directory}/stage-b-demo.sock`,
      revision, `stopped-${page.viewportSize()!.width}`);
    assert.equal(stoppedQuote.value.effectCount, beforeStop);
    await page.goto(input.origin);
  }
}

async function seedApprovalChat(store: EventStore, silo: string,
  conversationId: string, assistantId: string) {
  const server = await readEnv('server');
  const data: MessagePostedData = { conversationId, authorId: assistantId, authorKind: 'agent',
    contentType: 'text', utterance: 'An earlier message in this long chat.' };
  const db = connectProjectionDb(server['DATABASE_URL']!, failDatabase);
  try {
    await seedApprovalHistory(store, db.db, { silo, data, messageCount: 500 });
  } finally {
    await db.close();
  }
}

function failDatabase(error: Error) {
  throw error;
}
