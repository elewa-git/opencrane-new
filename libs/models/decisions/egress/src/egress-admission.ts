/** @file Check the active turn, access and spending before a computer can reach an external host. */

import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { JSONWebKeySet } from 'jose';
import { z } from 'zod';

import { changesTeamMembership } from '@opencrane/events-people-membership';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { tokenVerifier, verifyEgressCapability, type EgressCapability } from '@opencrane/auth-tokens';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import {
  assistantSettingsChangedDataSchema, sessionAssistantSchema,
} from '@opencrane/events-agents';
import type { SessionAssistant } from '@opencrane/events-agents/types';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import { egressPolicySubject } from '@opencrane/events-egress/domains';
import { egressObservationId } from '@opencrane/events-egress/observations';
import { budgetCallDispatchAdmittedDataSchema }
  from '@opencrane/events-budgets-records/reservations';
import { readEventFields } from '@opencrane/events-envelope/fields';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEgressDomains } from '@opencrane/isolation-network-egress/domains';
import { envelope } from '@opencrane/event-store/model-event';
import { takeRefusedAdmission } from '@opencrane/budgets-writer';
import { authorityFence, isAuthorityChanged } from '@opencrane/authz-checks/authority';
import { priceTableId } from '@opencrane/models-pricing';

import { egressHistory } from './egress-history.ts';
import { BudgetRefused, requireBudget } from '@opencrane/budgets-root/refusal';
import { BudgetActor } from '@opencrane/budgets-actor';
import { approvalActivity, requireActiveConversationTurn } from '@opencrane/models-decisions-activity';
import { turnRootBinding } from '@opencrane/budgets-root';
import { EgressRecheckFailure, type EgressRelayRegistry } from '@opencrane/isolation-network-relay';

const conversationAssistant = z.object({ assistantId: z.string() });
const computerBinding = conversationAssistant.extend({ computerId: z.string() });
const readyComputer = computerBinding.extend({ generation: z.number() });
const savedWork = computerBinding.extend({
  requesterId: z.string(),
  conversationId: z.string(),
  threadId: z.string(),
  // Check the payer only after checking whether the conversation has closed.
  payingGroupId: z.string().optional().catch(undefined),
});
const savedTurn = z.object({
  task: z.string().optional(),
  executionMode: z.string().optional(),
  sharingClass: z.string().optional(),
  // Any recorded root, including a malformed one, rules out the personal exception.
  rootId: z.json().optional(),
});
const teamMember = z.object({ memberId: z.string() });
const activeSetting = assistantSettingsChangedDataSchema.pick({ active: true }).strip();
const admissionIds = budgetCallDispatchAdmittedDataSchema.pick({
  callId: true, decisionId: true,
}).strip();
const webUnavailable = 'Web access unavailable for this turn';

class Revoked extends Error {}
class MissingRule extends Revoked {}
type Activity = Awaited<ReturnType<typeof approvalActivity>>;
type Read = ReturnType<typeof egressHistory>['read'];
type Fresh = Awaited<ReturnType<typeof authorityFence>>;

/** Revoke changed turns and pass the original failure through for every other outage. */
function turnCheckFailure<Cause>(cause: Cause): Revoked | Cause
{
  if (isAuthorityChanged(cause))
    return new Revoked('Egress refused', { cause });
  return cause;
}

/** Distinguish a missing permission receipt from an unavailable permission service. */
async function requireApplied(auth: ReturnType<typeof memberAuthorisation>, eventId: string) {
  const result = await auth.checkApplied(eventId);
  // Record a service outage separately from a confirmed missing receipt.
  if (result.status === 'unavailable') {
    throw result.error;
  }
  if (!result.allowed) {
    throw new Revoked('Egress refused');
  }
}

/** Match the requested connection to the current computer and active turn. */
function activeWork(claims: EgressCapability, activity: Activity)
{
  const computer = activity.computer.lifecycle;
  const turn = activity.computer.firstStart;
  if (!computer || computer.event.type !== 'computer.ready' || !turn ||
      turn.event.source !== 'opencrane-server' || activity.computer.firstClose ||
      activity.computer.control || turn.sequence <= computer.sequence)
    throw new Error('Egress refused');

  const started = requireWorkBinding(computer.event, turn.event, claims);
  requireActiveConversationTurn(activity.conversation, claims.turn);
  for (const row of activity.conversation)
  {
    if (row.event.type === 'conversation.closed')
      throw new Error('Egress refused');
    if (row.event.type === 'conversation.created' &&
        readEventFields(row.event, conversationAssistant).data?.assistantId !== claims.assistant)
      throw new Error('Egress refused');
  }
  const { payingGroupId } = started;
  if (payingGroupId === undefined)
    throw new Error('Egress refused');
  return { payingGroupId, admittedAt: turn.sequence };
}

/** Require the saved work to match the computer that accepted it. */
function requireWorkBinding(computer: EventEnvelope, turn: EventEnvelope, claims: EgressCapability)
{
  const ready = readEventFields(computer, readyComputer);
  const started = readEventFields(turn, savedWork);
  if (!ready.success || !started.success)
    throw new Error('Egress refused');

  const work = started.data;
  if (ready.data.assistantId !== claims.assistant || work.assistantId !== claims.assistant ||
      ready.data.computerId !== claims.computer || ready.data.generation !== claims.generation ||
      work.computerId !== claims.computer || work.requesterId !== claims.requester ||
      work.conversationId !== claims.conversation || work.threadId !== claims.thread)
    throw new Error('Egress refused');
  return work;
}

/** Apply the same saved turn checks when issuing a pass and when opening a connection. */
export function requireSavedEgressTurn(event: EventEnvelope, assistantKind?: string)
{
  const started = readEventFields(event, savedTurn);
  if (!started.success)
    throw new Error(webUnavailable);
  requireEgressTurn(started.data, assistantKind);
}

/** Check whether this kind of assistant turn may use a web connection. */
export function requireEgressTurn(started: z.infer<typeof savedTurn>, assistantKind?: string)
{
  const { executionMode } = started;
  // Allow personal Memory work through the ordinary domain and Activity checks.
  // Read the assistant kind from saved history; a turn token cannot prove it.
  // Keep turns with a shared spending allowance, including routines, outside this exception.
  const personalMemory = executionMode === 'restricted' && assistantKind === 'personal'
    && started.rootId === undefined;
  if (started.task !== 'chat_turn' || started.sharingClass !== undefined
    || (executionMode !== undefined && executionMode !== 'memory_free' && !personalMemory))
    throw new Error(webUnavailable);
}

/** Check the requester's access to the team named by the turn. */
async function checkTeam(binding: Binding, requester: string, assistant: SessionAssistant,
  fresh: Fresh, read: Read)
{
  if (assistant.kind !== 'team')
    return;
  const subject = `team-${assistant.ownerId}`;
  fresh.include(subject);
  const team = await read(subject, fresh.deadline);
  const auth = memberAuthorisation(binding);
  for (const change of team)
  {
    const membershipChange = changesTeamMembership(change.event.type);
    // Ignore other members' membership receipts. Keep all team-wide authority checks.
    if (membershipChange && readEventFields(change.event, teamMember).data?.memberId !== requester)
      continue;
    await requireApplied(auth, change.event.id);
  }
}

/** Confirm the requester still belongs to the organisation. */
async function checkMember(actor: BudgetActor, binding: Binding, claims: EgressCapability,
  fresh: Fresh, read: Read) {
  const auth = memberAuthorisation(binding);
  const members = await read(`member-${claims.requester}`, fresh.deadline);
  let member = false;
  for (const row of members) {
    const role = legacyMemberRole(row.event);
    if (role !== undefined) {
      member = role !== '';
      await requireApplied(auth, row.event.id);
    }
  }
  if (!member) throw new Revoked('Egress refused');
}

/** Check the current member and assistant before allowing the connection. */
async function checkAccess(actor: BudgetActor, binding: Binding, claims: EgressCapability,
  activity: Activity, fresh: Fresh, read: Read) {
  const auth = memberAuthorisation(binding);
  await checkMember(actor, binding, claims, fresh, read);
  const assistants = await read(`assistant-${claims.assistant}`, fresh.deadline);
  let active = false;
  let assistantKind: string | undefined;
  for (const row of assistants)
  {
    const setting = readEventFields(row.event, activeSetting);
    if (row.event.type === 'assistant.created')
    {
      active = true;
      const assistant = sessionAssistantSchema.parse(row.event.data);
      assistantKind = assistant.kind;
      await requireApplied(auth, row.event.id);
      await checkTeam(binding, claims.requester, assistant, fresh, read);
    }
    if (row.event.type === 'assistant.settings_changed' && setting.data?.active !== undefined)
      active = setting.data.active;
  }
  if (!active) {
    throw new Revoked('Egress refused');
  }
  const started = activity.computer.firstStart;
  if (!started) {
    throw new Revoked('Egress refused');
  }
  requireSavedEgressTurn(started.event, assistantKind);
  for (const row of activity.conversation) {
    if (['conversation.created', 'participant.added', 'participant.removed'].includes(row.event.type)) {
      await requireApplied(auth, row.event.id);
    }
  }
  const permissions = await Promise.all([auth.check(claims.requester, 'member'),
    auth.actsFor(claims.requester, claims.assistant),
    auth.conversation(claims.requester, claims.conversation, 'post')]);
  for (const permission of permissions) {
    if (permission.status === 'unavailable') {
      throw new Error('Egress unavailable');
    }
    if (!permission.allowed) {
      throw new Revoked('Egress refused');
    }
  }
}

/** Check the destination against the organisation's current rules. */
async function checkRules(actor: BudgetActor, claims: EgressCapability, fresh: Fresh) {
  fresh.include(egressPolicySubject(actor.silo));
  const policy = await readEgressDomains(actor.store, actor.silo, fresh.deadline);
  if (policy.sequence !== claims.siloPosition) {
    throw new MissingRule('domain_setting_changed');
  }
  if (policy.domains.length > 0 && !policy.domains.includes(claims.host)) {
    throw new MissingRule('domain_not_allowed');
  }
}

/** Record an error when a saved dispatch never reached a relay. */
async function recordRefusedDispatch(actor: BudgetActor, claims: EgressCapability) {
  const destinationDigest = sha256HexOfJson([claims.host, claims.port]);
  const details = { requestId: claims.jti, permitId: claims.jti, channel: claims.channel,
    destinationDigest, outcome: 'error' };
  const observationId = egressObservationId(actor.silo, claims.jti);
  // Save the existing error outcome without relay fields: no listener was registered.
  const event = envelope(actor.silo, `egress-${claims.jti}`, 'egress.observed',
    details, observationId);
  const command = { event, expectedSequence: 0, deadline: performance.now() + 1000 };
  const result = await actor.store.append(command);
  if (result.status !== 'appended') throw new Error('Egress refused');
}

/** Close only a refused admission saved for this request and decision. */
async function recordRefusedAdmission(actor: BudgetActor, claims: EgressCapability,
  decisionId: string, saved: EventEnvelope | undefined)
{
  if (saved?.silo !== actor.silo)
    return;
  const admission = readEventFields(saved, admissionIds);
  if (!admission.success || admission.data.callId !== claims.jti ||
      admission.data.decisionId !== decisionId)
    return;
  // Close only this invocation's saved admission, before any relay registration.
  await recordRefusedDispatch(actor, claims);
}

/** Check and record the request before registering its one permitted connection. */
export async function authoriseEgress(req: IncomingMessage, res: ServerResponse,
  actor: BudgetActor, identity: { jwks: JSONWebKeySet; issuer: string }, binding: Binding,
  registry?: EgressRelayRegistry) {
  let requestId: string = randomUUID();
  let contextDigest = '0'.repeat(64);
  let claims: EgressCapability | undefined;
  let auditAttempted = false;
  /** Save the outcome for this request before acting on the decision. */
  async function audit(outcome: 'allow' | 'deny', reason: string, fresh?: () => Promise<void>) {
    auditAttempted = true;
    const correlation = claims ? { requesterId: claims.requester, assistantId: claims.assistant,
      conversationId: claims.conversation, turnId: claims.turn } : {};
    const details = { requestId, route: 'egress', outcome, reason, contextDigest, ...correlation,
      ...(outcome === 'allow' ? { permitId: requestId } : {}) };
    const event = envelope(actor.silo, `decision-${requestId}`, 'decision.recorded', details);
    const command = { event, expectedSequence: 0, historyChecked: true as const,
      deadline: performance.now() + 2000, ...(fresh ? { checkAccess: fresh } : {}) };
    const saved = await actor.store.append(command);
    if (saved.status !== 'appended') throw new Error('Egress refused');
    return event.id;
  }
  try {
    if (!registry || req.method !== 'POST') throw new Error('Egress refused');
    const bearer = req.headers.authorization;
    if (!bearer?.startsWith('Bearer ')) throw new Error('Egress refused');
    const verifier = tokenVerifier(identity.jwks, identity.issuer);
    // Keep desktop passes closed until their saved lease and control checks are wired.
    const checked = await verifyEgressCapability(verifier, bearer.slice(7), 'command');
    if (checked.silo !== actor.silo || binding.silo !== actor.silo ||
        req.headers['x-egress-authority'] !== `${checked.host}:${checked.port}`) {
      throw new Error('Egress refused');
    }
    claims = checked;
    requestId = checked.jti;
    contextDigest = sha256HexOfJson(checked);
    const activity = await approvalActivity(actor.store, actor.silo, checked.assistant,
      checked.conversation, checked.turn, performance.now() + 10_000);
    const work = activeWork(checked, activity);
    const subjects = [`member-${checked.requester}`, `assistant-${checked.assistant}`];
    const proofStartedAt = performance.now();
    const fresh = await authorityFence(actor.store, proofStartedAt, subjects);
    const access = egressHistory(actor.store, actor.silo);
    await checkAccess(actor, binding, checked, activity, fresh, access.read);
    await checkRules(actor, checked, fresh);
    const expiresAt = Math.min(checked.exp * 1000, checked.turnExpiresAt,
      checked.grantExpiresAt, checked.leaseExpiresAt ?? Infinity);
    /** Recheck access within the time left for the original decision. */
    async function confirm() {
      await activity.confirm(fresh.deadline, false);
      await fresh();
      if (Date.now() >= expiresAt || req.socket.destroyed || res.destroyed) {
        throw new Error('Egress refused');
      }
    }
    await confirm();
    const decisionId = await audit('allow', 'egress_allowed', confirm);
    const modelCall = { model: 'computer-egress', priceTableId, requestId,
      computerId: checked.computer, generation: checked.generation,
      assistantId: checked.assistant, requesterId: checked.requester,
      conversationId: checked.conversation, turnId: checked.turn, threadId: checked.thread,
      payingGroupId: work.payingGroupId, contextDigest };
    const root = turnRootBinding(actor.state, checked.conversation, checked.turn);
    const dispatch = { callId: requestId, decisionId, bodyDigest: checked.operationDigest,
      modelCall, ...root };
    try {
      await actor.admitDispatch(dispatch, confirm, work.admittedAt, undefined, fresh.deadline);
    } catch (error) {
      const saved = takeRefusedAdmission(error);
      await recordRefusedAdmission(actor, checked, decisionId, saved);
      throw error;
    }
    // Recheck after append retries, within the original deadline. This is the last
    // authority check before registration; the relay's 60-second cap applies afterwards.
    /** Confirm access after saving the dispatch and before registering the relay. */
    async function confirmRegistration() {
      try {
        await confirm();
      } catch (error) {
        await recordRefusedDispatch(actor, checked);
        throw error;
      }
    }
    await confirmRegistration();
    /** Check for changes that would end an open connection. */
    async function checkCurrent() {
      const subjects = [...access.positions.keys()];
      const started = performance.now();
      for (;;) {
        const current = await authorityFence(actor.store, started, subjects);
        try {
          await activity.confirm(current.deadline, false);
        } catch (error) {
          throw turnCheckFailure(error);
        }
        await checkAccess(actor, binding, checked, activity, current, access.read);
        await checkRules(actor, checked, current);
        await actor.requireCurrent(current.deadline);
        requireBudget(actor.state, modelCall, actor.now(), work.admittedAt);
        try {
          await current();
          return;
        } catch (error) {
          // Recheck a concurrent change without extending the original deadline.
          if (!isAuthorityChanged(error)) throw error;
        }
      }
    }
    /** Distinguish revocation from a failed check when closing the relay. */
    async function recheck() {
      try {
        await checkCurrent();
      } catch (error) {
        const revoked = error instanceof Revoked || error instanceof BudgetRefused;
        throw new EgressRecheckFailure(revoked ? 'revoked' : 'unavailable', error);
      }
    }
    const registration = { proofStartedAt, recheck, confirm: confirmRegistration,
      permitId: requestId, host: checked.host, port: checked.port, expiresAt: checked.exp * 1000 };
    const relay = await registry.register(registration);
    res.setHeader('x-egress-relay', relay);
    res.end();
  } catch (error) {
    const reason = error instanceof MissingRule ? error.message : 'egress_refused';
    try {
      if (!auditAttempted) await audit('deny', reason);
    } catch {
      res.writeHead(503);
      res.end('{"reason":"egress_unavailable"}');
      return;
    }
    res.writeHead(403);
    const refusal = { reason };
    res.end(JSON.stringify(refusal));
  }
}
