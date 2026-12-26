/** @file Confirm eligibility for one spending limit before asking Models for the allowance. */
import { sha256HexOfJson as digestIdentity } from '@opencrane/events-digest';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { memberAuthorisation, grantStream } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz/checks/authority';
import { computerSummary } from '@opencrane/auth/computer-summary';
import { readStreamSummary } from '@opencrane/event-store/stream-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryMaintenanceBoundDataSchema, memoryMaintenanceRecordedDataSchema }
  from '@opencrane/events/memory';
import { modelForTask } from '@opencrane/models/routing';
import { providerTurnAdmission } from '@opencrane/models/provider-turns';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { decisionProvider } from '@opencrane/models/decision-provider';
import { RootBudgetRefused } from '@opencrane/models/root-budget';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import { isActiveModel, priceTableId } from '@opencrane/models-pricing';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { groupMembership, PayingGroupRefused } from '@opencrane/people/paying-group';
import { type ProviderSecrets } from '@opencrane/secrets/provider-secrets';
import { history } from '@opencrane/event-store/event-history';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { readAssistant, MemoryRefused } from '@opencrane/memory';

type Binding = z.infer<typeof memoryMaintenanceBoundDataSchema>;
type Intent = z.infer<typeof memoryMaintenanceRecordedDataSchema>;
type AccessKind = 'model' | 'mcp_server' | 'memory_read' | 'memory_write';
const readyComputer = z.object({ assistantId: z.string(), computerId: z.string(),
  generation: z.int().positive() });
const grantFields = z.object({ granteeKind: z.string().optional(),
  granteeId: z.string(), resourceType: z.string(), resourceId: z.string() });

export type MaintenanceAdmission = { actor: BudgetActor; secrets: ProviderSecrets | undefined;
  managedCalls: boolean;
  qualification: (silo: string) => Promise<{ confirm: () => void }> };
export class MaintenanceRootRefused extends Error {
  readonly reason: 'provider_unavailable' | 'access_denied' |
    'access_unavailable' | 'budget_unavailable' | 'price_unavailable';
  /** Keep the reason for the refusal on the saved nightly receipt. */
  constructor(reason: MaintenanceRootRefused['reason']) {
    super('Maintenance root refused');
    this.reason = reason;
  }
}

/** Keep the last checked position, including zero for an empty stream. */
function lastPosition(rows: StoredEvent[]): number {
  return rows.at(-1)?.sequence ?? 0;
}

/** Require the grant to belong to this resource and account for later revocations. */
function latestGrant(rows: StoredEvent[], kind: 'member' | 'assistant', id: string,
  resourceType: string, resourceId: string) {
  let active: StoredEvent | undefined;
  for (const row of rows) {
    const data = grantFields.parse(row.event.data);
    if (data.resourceType !== resourceType || data.resourceId !== resourceId ||
        row.event.subject !== grantStream(resourceType, resourceId)) {
      throw new MaintenanceRootRefused('access_unavailable');
    }
    if (data.granteeId !== id ||
        (data.granteeKind !== undefined && data.granteeKind !== kind)) {
      continue;
    }
    if (row.event.type === 'grant.given' && data.granteeKind === kind) {
      active = row;
    }
    if (row.event.type === 'grant.revoked') {
      active = undefined;
    }
  }
  return active;
}

/** Confirm that both grants have reached the permission service and still allow use. */
async function requireGrant(options: MemoryOptions, requester: string, assistantId: string,
  kind: AccessKind, resourceId: string, rows: StoredEvent[]) {
  const member = latestGrant(rows, 'member', requester, kind, resourceId);
  const assistant = latestGrant(rows, 'assistant', assistantId, kind, resourceId);
  if (!member || !assistant) throw new MaintenanceRootRefused('access_denied');
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(member.event.id) || !await auth.applied(assistant.event.id)) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const memberUse = await auth.use('person', requester, kind, resourceId);
  const assistantUse = await auth.use('assistant', assistantId, kind, resourceId);
  if (memberUse.status === 'unavailable' || assistantUse.status === 'unavailable') {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  if (!memberUse.allowed || !assistantUse.allowed) {
    throw new MaintenanceRootRefused('access_denied');
  }
}

/** Require a personal assistant that still acts for this member and payer. */
async function requireAssistantAccess(options: MemoryOptions, binding: Binding) {
  const requester = binding.memberId;
  const assistantId = binding.assistantId;
  const assistant = await readAssistant(options, assistantId);
  if (assistant.assistant.ownerId !== requester || assistant.assistant.kind !== 'personal' ||
      (assistant.assistant.payingGroupId &&
        assistant.assistant.payingGroupId !== binding.payingGroupId)) {
    throw new MaintenanceRootRefused('access_denied');
  }
  const auth = memberAuthorisation(options.binding);
  if (!await auth.applied(assistant.created.id)) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const acting = await auth.actsFor(requester, assistantId);
  if (acting.status === 'unavailable') {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  if (!acting.allowed) throw new MaintenanceRootRefused('access_denied');
}

/** Read the short access histories before starting the final two-second check. */
async function accessPreparation(options: MemoryOptions, binding: Binding, model: string) {
  const requester = binding.memberId;
  const assistantId = binding.assistantId;
  if (binding.scopeKind !== 'person' || binding.ownerId !== requester) {
    throw new MaintenanceRootRefused('access_denied');
  }
  const subjects = [`member-${requester}`, `assistant-${assistantId}`,
    `team-${binding.payingGroupId}`, grantStream('model', model),
    grantStream('mcp_server', 'memory'),
    grantStream('memory_read', binding.scopeId),
    grantStream('memory_write', binding.scopeId)];
  const deadline = performance.now() + 10_000;
  /** Share the same deadline across all access reads for the night. */
  function readSubject(subject: string) {
    return history(options.store, subject, options.silo, deadline);
  }
  const reads = subjects.map(readSubject);
  const histories = await Promise.all(reads);
  const positions = new Map<string, number>();
  for (let index = 0; index < subjects.length; index++) {
    positions.set(subjects[index]!, lastPosition(histories[index]!));
  }
  try {
    await readActiveMember(options.store, options.binding, requester);
    await groupMembership(options.store, options.silo, requester,
      binding.payingGroupId, options.binding, deadline);
    await requireAssistantAccess(options, binding);
    await requireGrant(options, requester, assistantId, 'model', model, histories[3]!);
    await requireGrant(options, requester, assistantId, 'mcp_server', 'memory', histories[4]!);
    await requireGrant(options, requester, assistantId,
      'memory_read', binding.scopeId, histories[5]!);
    await requireGrant(options, requester, assistantId,
      'memory_write', binding.scopeId, histories[6]!);
  } catch (error) {
    if (error instanceof MaintenanceRootRefused) throw error;
    if (error instanceof MemberAccessRefused || error instanceof PayingGroupRefused ||
        error instanceof MemoryRefused) {
      throw new MaintenanceRootRefused('access_denied');
    }
    throw new MaintenanceRootRefused('access_unavailable');
  }
  try {
    const fresh = await authorityFence(options.store, performance.now(), subjects,
      Infinity, positions);
    await fresh();
    return fresh;
  } catch {
    throw new MaintenanceRootRefused('access_unavailable');
  }
}

/** Use a ready computer only while nobody has taken control of it. */
async function computerChoice(options: MemoryOptions, assistantId: string) {
  const deadline = performance.now() + 10_000;
  /** Keep the position so the final check can detect a change of computer. */
  function takeComputer(summary: ReturnType<typeof computerSummary.empty>, sequence: number) {
    return { lifecycle: summary.lifecycle, control: summary.control, sequence };
  }
  const computer = await readStreamSummary(options.store, options.silo,
    `computer-${assistantId}`, computerSummary, deadline, takeComputer);
  const ready = readyComputer.safeParse(computer.lifecycle?.event.data);
  if (computer.lifecycle?.event.type !== 'computer.ready' || computer.control ||
      !ready.success || ready.data.assistantId !== assistantId) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  return { ...ready.data, sequence: computer.sequence };
}

/** Verify the maintenance model, price and credential before committing an allowance. */
async function selectedProvider(options: MemoryOptions, binding: Binding,
  secrets: ProviderSecrets | undefined) {
  const selected = await providerTurnAdmission(options.store, options.silo,
    binding.assistantId, performance.now() + 10_000);
  const choice = selected.choice;
  const model = modelForTask('frequent_automation');
  if (!selected.enabled || selected.draining || !choice || choice.state !== 'active') {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  if (!isActiveModel(choice.model)) {
    throw new MaintenanceRootRefused('price_unavailable');
  }
  if (choice.model !== model) {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  let provider: Awaited<ReturnType<typeof decisionProvider>>;
  const providerSubject = `provider-${choice.providerId}`;
  const providerPosition = await options.store.head(providerSubject,
    performance.now() + 10_000);
  try {
    provider = await decisionProvider(options.store, options.silo,
      choice, performance.now() + 10_000, providerPosition);
    await provider.credential(secrets, performance.now() + 10_000);
  } catch {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  return { choice, model, provider, providerSubject, providerPosition };
}

/** Require a published policy that still permits free corrections. */
async function correctionPolicy(options: MemoryOptions) {
  const policySubject = 'mcp-memory';
  const policyPosition = await options.store.head(policySubject,
    performance.now() + 10_000);
  let policy: Awaited<ReturnType<typeof readToolPolicy>>;
  try {
    policy = await readToolPolicy(options.store, options.silo, 'memory',
      performance.now() + 10_000);
  } catch {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  /** Reject paid or unreviewed corrections even when other tools are allowed. */
  function allowsCorrection(tool: typeof policy.tools[number]) {
    return tool.name === 'correct' && tool.reviewed && tool.mode === 'allow' &&
      tool.costCents === 0;
  }
  if (!policy.published || !policy.tools.some(allowsCorrection)) {
    throw new MaintenanceRootRefused('access_denied');
  }
  return { policySubject, policyPosition };
}

/** Give retries of this nightly batch the same turn while pinning its provider and payer. */
function rootBinding(options: MemoryOptions, intent: Intent, binding: Binding,
  computer: Awaited<ReturnType<typeof computerChoice>>,
  route: Awaited<ReturnType<typeof selectedProvider>>) {
  const { model, choice } = route;
  const identity = [options.silo, intent.scopeId, intent.nightId, intent.batchKey];
  const conversationId = digestIdentity([...identity, 'session']);
  const turnId = digestIdentity([...identity, 'turn']);
  const threadId = digestIdentity([...identity, 'thread']);
  const maintenance = { scopeId: intent.scopeId, nightId: intent.nightId,
    batchKey: intent.batchKey, inputRevision: intent.inputRevision,
    task: 'frequent_automation' as const, model, providerId: choice.providerId,
    bindingSequence: choice.bindingSequence, priceTableId };
  return { requesterId: binding.memberId, assistantId: binding.assistantId,
    payingGroupId: binding.payingGroupId, conversationId, turnId, threadId,
    computerId: computer.computerId, generation: computer.generation,
    allowanceCents: 100, maintenance };
}

/** Recheck access and the chosen provider inside the budget queue. */
async function confirmRootEvidence(options: MemoryOptions, intent: Intent, binding: Binding,
  scopePosition: number, fresh: Awaited<ReturnType<typeof authorityFence>>,
  route: Awaited<ReturnType<typeof selectedProvider>>,
  policy: Awaited<ReturnType<typeof correctionPolicy>>,
  computer: Awaited<ReturnType<typeof computerChoice>>,
  qualification: { confirm: () => void }) {
  try {
    qualification.confirm();
  } catch {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  try {
    await fresh();
  } catch {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const currentPolicyPosition = await options.store.head(policy.policySubject, fresh.deadline);
  if (currentPolicyPosition !== policy.policyPosition) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const current = await providerTurnAdmission(options.store, options.silo,
    binding.assistantId, fresh.deadline);
  if (!isDeepStrictEqual(current.choice, route.choice) || !current.enabled || current.draining) {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  try {
    await route.provider.confirm(fresh.deadline);
  } catch {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  const currentProviderPosition = await options.store.head(route.providerSubject, fresh.deadline);
  if (currentProviderPosition !== route.providerPosition) {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  const computerPosition = await options.store.head(`computer-${binding.assistantId}`,
    fresh.deadline);
  if (computerPosition !== computer.sequence) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const currentScopePosition = await options.store.head(`scope-${intent.scopeId}`,
    fresh.deadline);
  if (currentScopePosition !== scopePosition) {
    throw new MaintenanceRootRefused('access_unavailable');
  }
}

/** Record the agreed one-euro allowance only while access and provider checks remain valid. */
export async function admitMaintenanceRoot(options: MemoryOptions, intent: Intent,
  binding: Binding, scopePosition: number, admission: MaintenanceAdmission) {
  const { actor, secrets } = admission;
  if (actor.store !== options.store || actor.silo !== options.silo ||
      binding.acceptedCapCents !== 100 || intent.acceptedCapCents !== 100) {
    throw new MaintenanceRootRefused('budget_unavailable');
  }
  if (!admission.managedCalls) {
    throw new MaintenanceRootRefused('provider_unavailable');
  }
  const route = await selectedProvider(options, binding, secrets);
  const computer = await computerChoice(options, binding.assistantId);
  const policy = await correctionPolicy(options);
  let qualification: { confirm: () => void };
  try {
    qualification = await admission.qualification(options.silo);
  } catch {
    throw new MaintenanceRootRefused('access_unavailable');
  }
  const fresh = await accessPreparation(options, binding, route.model);
  const root = rootBinding(options, intent, binding, computer, route);
  /** Keep the original access deadline while waiting for the budget writer. */
  async function confirm() {
    await confirmRootEvidence(options, intent, binding, scopePosition, fresh,
      route, policy, computer, qualification);
  }
  try {
    const saved = await actor.setRootAllowance(root, confirm, fresh.deadline);
    return { rootId: saved.rootId, model: route.model, providerId: route.choice.providerId,
      allowanceCents: saved.allowanceCents };
  } catch (error) {
    if (error instanceof MaintenanceRootRefused) throw error;
    if (error instanceof RootBudgetRefused) {
      throw new MaintenanceRootRefused('budget_unavailable');
    }
    throw error;
  }
}
