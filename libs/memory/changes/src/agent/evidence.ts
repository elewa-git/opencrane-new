import { MemoryRefused } from '@opencrane/memory';
import type { Reference } from './admission.types.ts';
import type { RequestedTurn, TurnEvidence } from './evidence.types.ts';

/** Distinguish revisions with the same id in different scopes. */
function referenceKey(reference: Reference) {
  return JSON.stringify([reference.scopeId, reference.memoryId, reference.revision]);
}
/** Match the saved turn identity and every loaded revision before a change. */
function checkEvidence(context: RequestedTurn, evidence: TurnEvidence, dependencies: Reference[],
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
function checkTargetEvidence(operation: RequestedTurn['operation'], dependencies: Reference[],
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

export { checkEvidence };
