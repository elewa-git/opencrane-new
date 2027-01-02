/** @file Record a company request, its settlement and the exact private turn that completed. */

import { routineEvent as record } from './history/routine-event.ts';
import { expect, vi } from 'vitest';
import { conversationId, selection, SenderIdentity, SenderTurn, turnId } from './sender-identity.ts';
import { foldRoutine } from '@opencrane/events-routines-state';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { nats, actor, preparedComputer } from './sender-fixture.ts';

/** Break one link in the recorded proof of a successful company request. */
const CompanyFault = {
  UnknownResponse: 'unknown_response',
  MissingSettlement: 'missing_settlement',
  UnmatchedPermit: 'unmatched_permit',
} as const;

/** Pin the decision and transport evidence independently of the service under test. */
const CompanyProof = {
  Owner: 'company',
  OtherPermit: 'other-permit',
  Allow: 'allow',
  Approval: 'approval_used',
  Unknown: 'outcome_unknown',
  Responded: 'responded',
  Uncertain: 'transport_uncertain',
  Received: 'response_received',
  Settled: 'settled',
  Receipt: 'provider_receipt',
} as const;

export async function savedCompanySuccess(responseBeforeDecision = false,
  failure?: (typeof CompanyFault)[keyof typeof CompanyFault])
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
    ownerKind: CompanyProof.Owner, assistantId: root.assistantId, computerId: root.computerId,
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
    permitId: failure === CompanyFault.UnmatchedPermit ? CompanyProof.OtherPermit : permitId,
    route: 'mcp', outcome: CompanyProof.Allow, reason: CompanyProof.Approval,
    contextDigest: '1'.repeat(64), release });
  decision.source = 'models';
  decision.principal = { kind: SenderIdentity.System, id: 'models' };
  decision.correlation = { approval: release.approvalId };
  const response = record('company-response', `decision-${requestId}`,
    'tool.dispatch_recorded', { ...call, requestId, logicalRequestId: '2'.repeat(64),
      startedAt: new Date().toISOString(), durationMs: 3,
      outcome: failure === CompanyFault.UnknownResponse ? CompanyProof.Unknown : CompanyProof.Responded,
      evidence: failure === CompanyFault.UnknownResponse ? CompanyProof.Uncertain : CompanyProof.Received });
  response.source = 'models';
  response.principal = { kind: SenderIdentity.System, id: 'models' };
  const companyEvents = responseBeforeDecision ? [response, decision] : [decision, response];
  await nats.seed(companyEvents);
  const privateResult = record('company-private-result', `conversation-${conversationId}`,
    'agent.tool_call_finished', { ...call, status: SenderTurn.Completed });
  privateResult.source = 'computer-bridge';
  privateResult.principal = { kind: SenderIdentity.Agent, id: root.assistantId };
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
    reservationId, permitId: reservationId, settledCents: 260, outcome: CompanyProof.Settled,
    resolvedBy: 'alice', evidence: [{ kind: CompanyProof.Receipt, reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 260 }] });
  settlement.principal = { kind: SenderIdentity.Human, id: 'alice' };
  if (failure !== CompanyFault.MissingSettlement)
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
      return row.event.type === SenderTurn.Closed;
    }
    closure = rows.find(closedTurn);
    expect(closure).toBeDefined();
  }
  await vi.waitFor(savedClosure);
  expect(closure!.event.data).toMatchObject({ conversationId, turnId,
    task: 'chat_turn', assistantId: 'sales-assistant', computerId: SenderIdentity.Computer,
    requesterId: 'alice' });
  const terminalEvidence = { eventId: closure!.event.id, position: closure!.sequence };
  await actor.stopRoot(actor.state.roots[0]!.rootId, 'turn_ended',
    'computer-sales-assistant', terminalEvidence.position);
  return terminalEvidence;
}
