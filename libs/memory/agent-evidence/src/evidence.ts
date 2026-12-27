/** @file Match every loaded revision and the signed request to the original assistant turn. */
import { memoryContextRecordedDataSchema } from '@opencrane/events-memory-context';
import { correctTool } from '@opencrane/events-memory-catalogue';
import { MemoryRefused } from '@opencrane/memory';
import type { Reference } from './admission.types.ts';
import type { RequestedTurn, SavedTurn, TurnEvidence } from './evidence.types.ts';

const contextAction = memoryContextRecordedDataSchema.shape.action.enum;

/** Require the original requester, assistant and computer for this exact conversation turn. */
function sameTurn(saved: SavedTurn, request: RequestedTurn): boolean
{
  return saved.requesterId === request.requester &&
    saved.assistantId === request.assistant &&
    saved.computerId === request.computer &&
    saved.generation === request.generation &&
    saved.conversationId === request.conversation &&
    saved.turnId === request.turn &&
    saved.threadId === request.thread;
}

/** A fact id alone cannot distinguish another scope or a later edit. */
function includesReference(references: readonly Reference[], target: Reference): boolean
{
  for (const reference of references) {
    if (reference.scopeId === target.scopeId &&
        reference.memoryId === target.memoryId &&
        reference.revision === target.revision)
      return true;
  }
  return false;
}

/** Recall limits a turn to 32 references. Keep their fields intact when checking duplicates. */
function uniqueReferences(dependencies: readonly Reference[]): Reference[]
{
  const supplied: Reference[] = [];
  for (const dependency of dependencies) {
    if (includesReference(supplied, dependency))
      throw new MemoryRefused();
    supplied.push(dependency);
  }
  return supplied;
}

/** A correction supplies its target separately. Forget must already include it. */
function checkTargetEvidence(operation: RequestedTurn['operation'],
  supplied: Reference[], target: Reference): void
{
  if (operation === correctTool.name) {
    for (const dependency of supplied) {
      // Keep every revision of the target out of its replacement's dependencies.
      if (dependency.memoryId === target.memoryId)
        throw new MemoryRefused();
    }
    supplied.push(target);
    return;
  }
  if (!includesReference(supplied, target))
    throw new MemoryRefused();
}

/** Match the signed turn and every loaded revision before saving a change. */
export function checkEvidence(context: RequestedTurn, evidence: TurnEvidence,
  dependencies: readonly Reference[], target?: Reference): void
{
  const { saved, chat } = evidence;
  const state = chat.memoryContext;
  if (!saved || state?.status !== contextAction.loaded || !sameTurn(saved, context))
    throw new MemoryRefused();

  const supplied = uniqueReferences(dependencies);
  if (target)
    checkTargetEvidence(context.operation, supplied, target);
  if (supplied.length !== state.references.length)
    throw new MemoryRefused();

  for (const reference of state.references) {
    if (reference.scopeId !== context.scopes[0] || !includesReference(supplied, reference))
      throw new MemoryRefused();
  }
}
