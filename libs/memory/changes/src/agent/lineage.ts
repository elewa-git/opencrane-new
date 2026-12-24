import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store';
import { memoryReferences, type MemoryContext,
  type parseMemoryRequest } from '@opencrane/models';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { MemoryRefused, type MemoryOptions } from '@opencrane/memory';
import type { readRecallContext } from '@opencrane/memory-recall/delivery';

const turnData = z.object({ turnId: z.string() });
type Evidence = Awaited<ReturnType<typeof readRecallContext>>;
type Reference = NonNullable<Evidence['chat']['memoryContext']>['references'][number];

/** Distinguish revisions with the same id in different scopes. */
function referenceKey(reference: Reference) {
  return JSON.stringify([reference.scopeId, reference.memoryId, reference.revision]);
}
/** Match the saved turn identity and every loaded revision before a change. */
function checkEvidence(context: MemoryContext, evidence: Evidence, dependencies: Reference[],
  target?: Reference) {
  const { saved, chat } = evidence;
  const state = chat.memoryContext;
  if (!saved || state?.status !== 'loaded') {
    throw new MemoryRefused();
  }
  const recorded = [saved.requesterId, saved.assistantId, saved.computerId, saved.generation,
    saved.conversationId, saved.turnId, saved.threadId];
  const current = [context.requester, context.assistant, context.computer, context.generation,
    context.conversation, context.turn, context.thread];
  if (JSON.stringify(recorded) !== JSON.stringify(current)) {
    throw new MemoryRefused();
  }
  const keys = dependencies.map(referenceKey);
  const supplied = new Set(keys);
  if (supplied.size !== dependencies.length) {
    throw new MemoryRefused();
  }
  if (target) {
    checkTargetEvidence(context.operation, dependencies, supplied, target);
  }
  if (supplied.size !== state.references.length) {
    throw new MemoryRefused();
  }
  for (const reference of state.references) {
    if (reference.scopeId !== context.scopes[0] || !supplied.has(referenceKey(reference))) {
      throw new MemoryRefused();
    }
  }
}

/** Require the original target and prevent a correction from depending on itself. */
function checkTargetEvidence(operation: MemoryContext['operation'], dependencies: Reference[],
  supplied: Set<string>, target: Reference) {
  if (operation === 'correct') {
    for (const dependency of dependencies) {
      // Keep every revision of the target out of its replacement's dependencies.
      if (dependency.memoryId === target.memoryId) {
        throw new MemoryRefused();
      }
    }
    supplied.add(referenceKey(target));
  }
  if (!supplied.has(referenceKey(target))) {
    throw new MemoryRefused();
  }
}

/** Check access before and after reading changes to the turn. */
function confirmAgentLineage(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, dependencies: Reference[], confirmRights: () => Promise<unknown>,
  deadline: number, target?: Reference) {
  checkEvidence(context, evidence, dependencies, target);
  const confirmChanges = confirmLineageChanges(options, context, evidence, confirmRights, deadline);
  /** Confirm rights again after checking for later changes to this turn. */
  async function confirm() {
    await confirmRights();
    await confirmChanges();
  }
  return confirm;
}

export type RememberLineageAccess = {
  confirmRights: () => Promise<unknown>;
  deadline: number;
};

/** Keep the first access check and verify the revisions behind this new fact. */
export function confirmRememberLineage(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, dependencies: Reference[], access: RememberLineageAccess) {
  checkEvidence(context, evidence, dependencies);
  // Keep the call's earlier access check. Confirm all rights after reading later chat changes.
  return confirmLineageChanges(options, context, evidence, access.confirmRights, access.deadline);
}

/** Watch for conversation closure and changes to this turn since it loaded its input. */
function confirmLineageChanges(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, confirmRights: () => Promise<unknown>, deadline: number) {
  /** Refuse stale or withdrawn input even if the original grant was valid. */
  async function confirm() {
    // Read only changes since the saved evidence, including participation-stream closure.
    const rows = options.store.readStream(`conversation-${context.conversation}`,
      evidence.chat.sequence + 1, deadline, true);
    for await (const row of rows) {
      const event = row.event;
      const relevant = event.type === 'agent.memory_context_recorded' ||
        event.type === 'agent.turn_completed' || event.type === 'agent.turn_failed';
      if (event.silo !== options.silo || event.type === 'conversation.closed') {
        throw new MemoryRefused();
      }
      if (relevant) {
        const data = turnData.parse(event.data);
        if (data.turnId === context.turn) {
          throw new MemoryRefused();
        }
      }
    }
    // Recheck access because grants can change while the conversation tail is read.
    await confirmRights();
    if (Date.now() >= context.exp * 1000 || performance.now() >= deadline) {
      throw new MemoryRefused();
    }
  }
  return confirm;
}

type Input = ReturnType<typeof parseMemoryRequest>['input'];
/** Check the proof and target before allowing a correction or deletion. */
export async function checkAgentChange(options: MemoryOptions, context: MemoryContext,
  evidence: Evidence, input: Input, secret: string, confirmRights: () => Promise<unknown>,
  deadline: number, preparedRows?: StoredEvent[]) {
  if (!input) {
    return;
  }
  if (input.operation !== 'correct' && input.operation !== 'forget') {
    return;
  }
  const target = { scopeId: input.scopeId, memoryId: input.memoryId,
    revision: input.expectedRevision };
  const loaded = evidence.chat.memoryContext?.references ?? [];
  const dependencies = input.operation === 'correct' ? input.dependsOn : loaded;
  const proved = [...dependencies, target];
  checkRecallProof(secret, context, input.recallProof, proved,
    evidence.inputGeneration, target);
  const confirmLineage = confirmAgentLineage(options, context, evidence, dependencies,
    confirmRights, deadline, target);
  if (!preparedRows) {
    throw new MemoryRefused();
  }
  const rows = [...preparedRows];
  const from = (rows.at(-1)?.sequence ?? 0) + 1;
  // Read only later changes. Initial scope history belongs to preparation.
  for await (const row of options.store.readStream(`scope-${input.scopeId}`, from, deadline)) {
    if (row.event.silo !== options.silo) {
      throw new MemoryRefused();
    }
    rows.push(row);
  }
  /** Refuse a replacement or deletion when a supporting revision is no longer current. */
  function requireReferences() {
    const references = memoryReferences(rows, options.silo, target.scopeId, 'event-only');
    for (const reference of proved) {
      if (references.current(reference) !== 'current') {
        throw new MemoryRefused();
      }
    }
  }
  requireReferences();
  /** Verify the revisions again after the last asynchronous access check. */
  async function confirm() {
    await confirmLineage();
    requireReferences();
  }
  return { rows, confirm, input };
}
