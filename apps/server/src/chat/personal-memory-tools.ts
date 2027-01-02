/** @file Decide which personal Memory tools a turn may use and prepare them for the computer. */
import { RecallMessage, recallReceipt } from '@opencrane/events-memory-recall/receipt';
import { z } from 'zod';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { readDeploymentQualification } from '../qualification/reader.ts';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { approvalActivity, confirmDecisionAccess } from '@opencrane/models-decisions-activity';
import { LoadedMemoryRefused } from '@opencrane/isolation-workloads-readiness/refusal';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { memoryHistory } from '@opencrane/memory/access-history';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import { decisionAuthorityFence } from '@opencrane/authz-checks/authority';
import { buildPrivateTurnCorrectTools, buildPrivateTurnForgetTools,
  buildPrivateTurnMemoryTools, buildPrivateTurnRecallTools, buildPrivateTurnRememberTools,
  checkPrivateTurnTools } from '@opencrane/tools-offers/turn-tools';

const builders = { recall: buildPrivateTurnRecallTools, remember: buildPrivateTurnRememberTools,
  correct: buildPrivateTurnCorrectTools, forget: buildPrivateTurnForgetTools,
  all: buildPrivateTurnMemoryTools };
type Input = Omit<Parameters<typeof buildPrivateTurnRecallTools>[0], 'canUse'> & {
  store: EventStore;
  binding: Binding;
  operation: keyof typeof builders;
};

/**
 * Offer Memory tools only if the member and assistant may still use them once all checks finish.
 * Return no tools when a check is unavailable. Throw if the member has left the organisation.
 */
export async function preparePersonalMemoryTools(input: Input) {
  const original = { ...input };
  const deadline = performance.now() + 10_000;
  try {
    // Read saved membership before the catalogue or permissions can fail.
    const membership = await savedMember(original, deadline);
    if (original.binding.silo !== original.silo) {
      return [];
    }
    let access: Awaited<ReturnType<typeof preparationAccess>>;
    async function readServer(serverId: string) {
      // Let the builder check its private caller and qualification before asking IAM.
      access = await preparationAccess(original, membership, deadline);
      if (!access) {
        return undefined;
      }
      return original.readServer(serverId);
    }
    function canUse(serverId: string, kind: 'person' | 'assistant', subject: string) {
      if (!access) {
        return Promise.resolve(false);
      }
      return access.canUse(serverId, kind, subject);
    }
    const prepared = { ...original, readServer, canUse };
    const tools = await builders[original.operation](prepared);
    await confirmPositions(original, membership.positions, deadline);
    // Reject replacements of the trusted inputs as well as changes inside their objects.
    function unchanged([key, value]: [string, unknown]) {
      return Reflect.get(input, key) === value;
    }
    const fields = Object.entries(original);
    if (!fields.every(unchanged)) {
      return [];
    }
    if (!prepared.caller || !prepared.grant) {
      return [];
    }
    const identity = { caller: prepared.caller, grant: prepared.grant };
    // Recheck the original approval after our final store reads have finished.
    if (!checkPrivateTurnTools(tools, identity)) {
      return [];
    }
    return tools;
  } catch (error) {
    // Keep an established refusal even if a later membership read would fail.
    if (error instanceof MemberAccessRefused) {
      throw error;
    }
    try {
      // Detect removal during a failed dependency read without asking IAM again.
      await savedMember(original, deadline);
    } catch (membershipError) {
      if (membershipError instanceof MemberAccessRefused) {
        throw membershipError;
      }
    }
    return [];
  }
}

async function savedMember(input: Input, deadline: number) {
  const membership = await currentMembership(input.store, input.silo, input.requesterId,
    undefined, deadline);
  if (!membership.role) {
    throw new MemberAccessRefused('Active silo membership required');
  }
  return membership;
}

type Membership = Awaited<ReturnType<typeof currentMembership>>;

async function preparationAccess(input: Input, membership: Membership, deadline: number) {
  const auth = memberAuthorisation(input.binding);
  const permission = await auth.check(input.requesterId, 'member');
  if (permission.status === 'unavailable') {
    throw new Error('Permissions unavailable');
  }
  if (!permission.allowed) {
    throw new MemberAccessRefused('Membership unavailable');
  }
  const facts = await accessFacts(input, membership, deadline);
  for (const row of facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('Permissions still being applied');
    }
    requireTime(deadline);
  }
  const requester = await auth.use('person', input.requesterId, 'mcp_server', 'memory');
  if (requester.status !== 'ok' || !requester.allowed) {
    return undefined;
  }
  const assistant = await auth.use('assistant', input.assistantId, 'mcp_server', 'memory');
  if (assistant.status !== 'ok' || !assistant.allowed) {
    return undefined;
  }
  await confirmPositions(input, membership.positions, deadline);
  function canUse(serverId: string, kind: 'person' | 'assistant', subject: string) {
    if (serverId !== 'memory') {
      return Promise.resolve(false);
    }
    if (kind === 'person') {
      return Promise.resolve(subject === input.requesterId);
    }
    return Promise.resolve(subject === input.assistantId);
  }
  return { canUse };
}

async function accessFacts(input: Input, membership: Membership, deadline: number) {
  const facts = [...membership.facts];
  async function capture(subject: string) {
    const rows = await memoryHistory(input.store, subject, input.silo, deadline);
    membership.positions.set(subject, rows.at(-1)?.sequence ?? 0);
    facts.push(...rows);
    return rows;
  }
  const grants = await capture(grantStream('mcp_server', 'memory'));
  const teams = new Set<string>();
  for (const row of grants) {
    let grant;
    if (row.event.type === 'grant.given') {
      grant = grantGivenDataSchema.parse(row.event.data);
    } else {
      grant = grantRevokedDataSchema.parse(row.event.data);
    }
    if (grant.granteeKind === 'team') {
      teams.add(`team-${grant.granteeId}`);
    }
  }
  // Include past team grants while IAM might still be applying their removal.
  for (const subject of teams) {
    await capture(subject);
  }
  return facts;
}

function requireTime(deadline: number) {
  if (performance.now() >= deadline) {
    throw new Error('Memory tool preparation expired');
  }
}

async function confirmPositions(input: Input, positions: ReadonlyMap<string, number>,
  deadline: number) {
  requireTime(deadline);
  // Check membership first so another unavailable stream cannot hide saved removal.
  const membership = await savedMember(input, deadline);
  for (const [subject, position] of membership.positions) {
    if (positions.get(subject) !== position) {
      throw new Error('Access changed');
    }
  }
  for (const [subject, position] of positions) {
    if (await input.store.head(subject, deadline) !== position) {
      throw new Error('Access changed');
    }
  }
  requireTime(deadline);
}

const stopIdentity = z.object({ turnId: z.string() });

type RecallLoadInput = Pick<Input, 'store' | 'binding' | 'silo' | 'requesterId' |
  'assistantId' | 'baseMessageBytes' | 'caller' | 'callers' | 'grant'>;

async function readRecallServer(input: RecallLoadInput, deadline: number) {
  const policy = await readToolPolicy(input.store, input.silo, 'memory', deadline);
  if (!policy.catalogue) {
    return undefined;
  }
  const available = policy.catalogue.tools ?? [];
  function definition(tool: typeof available[number]) {
    return { name: tool.name, revision: tool.revision,
      ...(tool.definition === undefined ? {} : { definition: tool.definition }) };
  }
  function choice(tool: typeof policy.tools[number]) {
    return { name: tool.name, revision: tool.revision, reviewed: tool.reviewed, mode: tool.mode,
      ...(tool.costCents === undefined ? {} : { costCents: tool.costCents }) };
  }
  const discoveryTools = available.map(definition);
  function offered(tool: typeof policy.tools[number]) {
    return tool.name === 'recall' || tool.name === 'remember' || tool.name === 'correct'
      || tool.name === 'forget';
  }
  const offeredTools = policy.tools.filter(offered);
  const policyTools = offeredTools.map(choice);
  return { serverId: 'memory', connectionId: policy.connectionId, published: policy.published,
    accountMode: policy.accountMode, discoveryTools, policyTools,
    ...(policy.catalogue.serverInfo ? { serverInfo: policy.catalogue.serverInfo } : {}) };
}

// Keep this preparation local. Only request contains fields for the computer bridge.
/**
 * Build the tool message for one waiting turn. The caller must send request to the computer, pass
 * the reply to complete and call confirm before the turn starts. A failed check refuses the load.
 */
export async function preparePersonalRecallLoad(input: RecallLoadInput, pending: unknown) {
  const deadline = performance.now() + 10_000;
  const local = { ...input };
  const readServer = readRecallServer.bind(undefined, local, deadline);
  const original: Input = { ...local, operation: 'all', turn: undefined, readServer,
    scopeId: memoryScopeId(input.silo, 'person', input.requesterId) };
  try {
    const prepared = await prepareRecallRequest(original, pending, deadline);
    const completion = createRecallCompletion(original, prepared, deadline);
    prepared.measured.confirm();
    requireRecallCaller(original, prepared.tools);
    return { request: prepared.request, ...completion };
  } catch (error) {
    return refuseRecallLoad(original, deadline, error);
  }
}

/** Check the pending receipt and save the access positions before offering private tools. */
async function prepareRecallRequest(input: Input, pending: unknown, deadline: number) {
  const membership = await savedMember(input, deadline);
  const receipt = recallReceipt.parse(pending);
  const expected = expectedRecallReceipt(input, receipt.loadId);
  requireSameReceipt(receipt, expected, RecallMessage.Pending);
  await accessFacts(input, membership, deadline);
  for (const subject of [`assistant-${input.assistantId}`, 'mcp-memory']) {
    const position = await input.store.head(subject, deadline);
    membership.positions.set(subject, position);
  }
  const measured = await readDeploymentQualification(input.silo);
  const prepared = await savedRecallTools(input, measured, membership.positions, deadline);
  await confirmPositions(input, membership.positions, deadline);
  await prepared.confirm();
  const encoded = JSON.stringify(prepared.tools);
  const request = { ...receipt, type: RecallMessage.Load, tools: structuredClone(prepared.tools) };
  if (Buffer.byteLength(JSON.stringify(request)) > 120 * 1024) {
    throw new LoadedMemoryRefused();
  }
  return { request, tools: prepared.tools, positions: membership.positions, expected, measured,
    encoded };
}

type RecallPreparation = Awaited<ReturnType<typeof prepareRecallRequest>>;

function createRecallCompletion(input: Input, prepared: RecallPreparation, deadline: number) {
  let used = false;
  let accepted: unknown;
  async function complete(reply: unknown) {
    try {
      if (used) {
        throw new LoadedMemoryRefused();
      }
      // Consume even a bad receipt. A lost or refused load must never be resent.
      used = true;
      const completed = await completeRecallLoad(input, prepared, reply, deadline);
      prepared.measured.confirm();
      completed.current.confirm();
      requireRecallCaller(input, completed.tools);
      accepted = reply;
      return completed.tools;
    } catch (error) {
      return refuseRecallLoad(input, deadline, error);
    }
  }
  async function confirm() {
    try {
      if (!accepted) {
        throw new LoadedMemoryRefused();
      }
      const completed = await completeRecallLoad(input, prepared, accepted, deadline);
      prepared.measured.confirm();
      completed.current.confirm();
      requireRecallCaller(input, completed.tools);
    } catch (error) {
      return refuseRecallLoad(input, deadline, error);
    }
  }
  return { complete, confirm };
}

/** Recheck the caller, access positions and deployment before accepting the loaded tools. */
async function completeRecallLoad(input: Input, preparation: RecallPreparation,
  reply: unknown, deadline: number) {
  const { positions, expected, measured, encoded } = preparation;
  await confirmPositions(input, positions, deadline);
  requireSameReceipt(recallReceipt.parse(reply), expected, RecallMessage.Loaded);
  const currentIdentity = expectedRecallReceipt(input, expected.loadId);
  requireSameReceipt(currentIdentity, expected, RecallMessage.Pending);
  const current = await readDeploymentQualification(input.silo);
  if (current.runId !== measured.runId) {
    throw new LoadedMemoryRefused();
  }
  const prepared = await savedRecallTools(input, current, positions, deadline);
  const tools = prepared.tools;
  if (JSON.stringify(tools) !== encoded) {
    throw new LoadedMemoryRefused();
  }
  await confirmPositions(input, positions, deadline);
  await prepared.confirm();
  return { tools, current };
}

function requireRecallCaller(input: Input,
  tools: Awaited<ReturnType<typeof preparePersonalMemoryTools>>) {
  const identity = { caller: input.caller!, grant: input.grant! };
  if (!checkPrivateTurnTools(tools, identity)) {
    throw new LoadedMemoryRefused();
  }
}

/** Bind the load to the member, turn, thread and expiry of the original grant. */
function expectedRecallReceipt(input: Input, loadId: string) {
  const grant = input.grant;
  if (!grant || input.operation !== 'all') {
    throw new LoadedMemoryRefused();
  }
  return { type: RecallMessage.Pending, loadId, silo: input.silo,
    requesterId: input.requesterId, assistantId: input.assistantId,
    computerId: grant.computerId, conversationId: grant.conversation,
    turnId: grant.turnId, threadId: grant.thread, generation: grant.generation,
    inputGeneration: grant.inputGeneration, expiresAt: grant.expires };
}

/** Reject a late or mismatched reply even if it names the expected turn. */
function requireSameReceipt(actual: z.infer<typeof recallReceipt>,
  expected: z.infer<typeof recallReceipt>, type: z.infer<typeof recallReceipt>['type']) {
  if (actual.type !== type || expected.expiresAt <= Date.now()) {
    throw new LoadedMemoryRefused();
  }
  for (const [name, value] of Object.entries(expected)) {
    if (name !== 'type' && Reflect.get(actual, name) !== value) {
      throw new LoadedMemoryRefused();
    }
  }
}

async function savedRecallTools(input: Input,
  measured: Awaited<ReturnType<typeof readDeploymentQualification>>,
  positions: ReadonlyMap<string, number>, deadline: number) {
  const grant = input.grant;
  if (!grant) {
    throw new LoadedMemoryRefused();
  }
  const activity = await readRecallActivity(input, grant, deadline);
  const computer = activity.computer;
  const claims = { silo: input.silo, requester: input.requesterId, assistant: input.assistantId,
    computer: grant.computerId, generation: grant.generation, conversation: grant.conversation,
    turn: grant.turnId, thread: grant.thread };
  const memory = await prepareLoadedMemory(input.store, input.binding, claims,
    activity.conversation, deadline);
  await requirePersonalRecallOwner(input, deadline);
  if (!computer.firstStart) {
    throw new LoadedMemoryRefused();
  }
  const turn = { ...computer, firstStart: computer.firstStart, hasStart: true };
  const prepared = { ...input, turn, ...measured.catalogue };
  const tools = await preparePersonalMemoryTools(prepared);
  if (tools.length !== 1) {
    throw new LoadedMemoryRefused();
  }
  // Read history first, then check only small access streams within two seconds.
  const subjects = [...positions.keys()];
  const authority = await decisionAuthorityFence(input.store, performance.now(), subjects,
    input.requesterId, input.assistantId, undefined, deadline);
  async function confirmActivity() {
    await confirmDecisionAccess(activity, authority, false, true);
  }
  const fresh = Object.assign(confirmActivity, authority);
  async function confirm() {
    await confirmActivity();
    if (memory.loaded) {
      await memory.confirm(fresh);
      await confirmActivity();
    }
    measured.confirm();
  }
  await confirm();
  return { tools, confirm };
}

async function readRecallActivity(input: Input, grant: NonNullable<Input['grant']>,
  deadline: number) {
  const activity = await approvalActivity(input.store, input.silo, input.assistantId,
    grant.conversation, grant.turnId, deadline);
  const chat = await readChatFacts(input.store, input.silo, grant.conversation, grant.turnId);
  if (chat.memoryContext?.status === 'invalidated' || chat.memoryContext?.status === 'ended') {
    throw new LoadedMemoryRefused();
  }
  const computer = activity.computer;
  const lifecycle = z.object({ computerId: z.literal(grant.computerId),
    generation: z.literal(grant.generation) });
  if (computer.lifecycle?.event.type !== 'computer.ready' || computer.control
    || !lifecycle.safeParse(computer.lifecycle.event.data).success
    || chat.conversationClosed || chat.turnEnded) {
    throw new LoadedMemoryRefused();
  }
  for (const row of activity.conversation) {
    if (row.event.type === 'agent.turn_stop_requested'
      && stopIdentity.parse(row.event.data).turnId === grant.turnId) {
      throw new LoadedMemoryRefused();
    }
  }
  return activity;
}

async function requirePersonalRecallOwner(input: Input, deadline: number) {
  const assistants = await memoryHistory(input.store, `assistant-${input.assistantId}`,
    input.silo, deadline);
  function isCreation(row: typeof assistants[number]) {
    return row.event.type === 'assistant.created';
  }
  const owner = z.object({ kind: z.literal('personal'), ownerId: z.literal(input.requesterId) });
  const created = assistants.find(isCreation);
  owner.parse(created?.event.data);
}

async function refuseRecallLoad(input: Input, deadline: number, error: unknown): Promise<never> {
  if (error instanceof MemberAccessRefused) {
    throw error;
  }
  try {
    await savedMember(input, deadline);
  } catch (membershipError) {
    if (membershipError instanceof MemberAccessRefused) {
      throw membershipError;
    }
  }
  throw new LoadedMemoryRefused();
}
