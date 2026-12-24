/** @file Record a company request, its settlement and the exact private turn that completed. */

import { routineEvent as record } from '../routine-event.ts';
import { expect, vi } from 'vitest';
import { conversationId, selection, turnId } from './sender-identity.ts';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { nats, actor, preparedComputer } from './sender-fixture.ts';

export async function savedCompanySuccess(responseBeforeDecision = false,
  failure?: 'unknown_response' | 'missing_settlement' | 'unmatched_permit')
{
  const root = actor.state.roots[0]!;
  const routineRows = await history(nats.store, 'routine-orders', 'test');
  let state: RoutineState | undefined;
  for (const row of routineRows) state = foldRoutine(state, row.event);
  const run = state?.activeRun;
  if (!run)
    throw new Error('Fixture run missing');
  const requestId = '00000000-0000-4000-8000-000000000106';
  const permitId = 'company-permit';
  const call = { conversationId, turnId, callId: 'company-call',
    serverId: 'company-server', toolName: 'read' };
  const definition = run.definition;
  const release = { requestId, permitId, connectionId: definition.connectionId,
    profileId: definition.profileId, leaseId: 'lease', generation: 1,
    purpose: 'tool_call', userId: definition.ownerId, ownerId: definition.ownerId,
    ownerKind: 'company', assistantId: root.assistantId, computerId: root.computerId,
    computerGeneration: root.generation, conversationId, turnId,
    threadId: root.threadId, serverId: call.serverId, toolName: call.toolName,
    profileRevision: definition.profileRevision, selectionRevision: 1, policyRevision: 1,
    argumentsDigest: 'a'.repeat(64), scopeDigest: 'b'.repeat(64),
    accountDigest: 'c'.repeat(64), issuedAt: 1_800_000_000_000,
    expiresAt: 1_800_000_030_000, routineId: 'orders', occurrenceId: 'occurrence',
    companyAccountId: definition.companyAccountId, payingGroupId: root.payingGroupId,
    connectionRevision: definition.connectionRevision, schemaDigest: 'd'.repeat(64),
    toolRevision: 'e'.repeat(64), approvalId: 'f'.repeat(64), rootId: root.rootId,
    destinationDigest: '0'.repeat(64) };
  const decision = record('company-decision', `decision-${requestId}`, 'decision.recorded', {
    ...call, requestId, requesterId: root.requesterId, assistantId: root.assistantId,
    permitId: failure === 'unmatched_permit' ? 'other-permit' : permitId,
    route: 'mcp', outcome: 'allow', reason: 'approval_used',
    contextDigest: '1'.repeat(64), release });
  decision.source = 'models';
  decision.principal = { kind: 'system', id: 'models' };
  decision.correlation = { approval: release.approvalId };
  const response = record('company-response', `decision-${requestId}`,
    'tool.dispatch_recorded', { ...call, requestId, logicalRequestId: '2'.repeat(64),
      startedAt: new Date().toISOString(), durationMs: 3,
      outcome: failure === 'unknown_response' ? 'outcome_unknown' : 'responded',
      evidence: failure === 'unknown_response' ? 'transport_uncertain' : 'response_received' });
  response.source = 'models';
  response.principal = { kind: 'system', id: 'models' };
  const companyEvents = responseBeforeDecision ? [response, decision] : [decision, response];
  await nats.seed(companyEvents);
  const privateResult = record('company-private-result', `conversation-${conversationId}`,
    'agent.tool_call_finished', { ...call, status: 'completed' });
  privateResult.source = 'computer-bridge';
  privateResult.principal = { kind: 'agent', id: root.assistantId };
  await nats.seed([privateResult]);
  const resultReference = { eventId: privateResult.id,
    position: await nats.store.head(privateResult.subject) };
  const modelCall = { model: 'gpt-6-luna', priceTableId,
    computerId: root.computerId, generation: root.generation,
    requesterId: root.requesterId, assistantId: root.assistantId,
    conversationId, turnId, threadId: root.threadId,
    payingGroupId: root.payingGroupId, contextDigest: '1'.repeat(64) };
  const reservationId = await actor.beginCall(modelCall, undefined, undefined,
    root.rootId);
  const settlement = envelope('test', `effect-${reservationId}`, 'effect.resolved', {
    reservationId, permitId: reservationId, settledCents: 260, outcome: 'settled',
    resolvedBy: 'alice', evidence: [{ kind: 'provider_receipt', reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 260 }] });
  settlement.principal = { kind: 'human', id: 'alice' };
  if (failure !== 'missing_settlement')
    await actor.settle(settlement);
  return { requestId, resultReference, reservationId, root };
}

export async function completedNativeTurn()
{
  preparedComputer.finish(selection.threadId);
  let closure: Awaited<ReturnType<typeof history>>[number] | undefined;
  async function savedClosure()
  {
    const rows = await history(nats.store, 'computer-sales-assistant', 'test');
    function closedTurn(row: (typeof rows)[number])
    {
      return row.event.type === 'computer.turn_closed';
    }
    closure = rows.find(closedTurn);
    const terminal = expect(closure);
    terminal.toBeDefined();
  }
  await vi.waitFor(savedClosure);
  const closedTurnData = expect(closure!.event.data);
  closedTurnData.toMatchObject({ conversationId, turnId,
    task: 'chat_turn', assistantId: 'sales-assistant', computerId: 'computer',
    requesterId: 'alice' });
  const terminalEvidence = { eventId: closure!.event.id, position: closure!.sequence };
  await actor.stopRoot(actor.state.roots[0]!.rootId, 'turn_ended',
    'computer-sales-assistant', terminalEvidence.position);
  return terminalEvidence;
}
