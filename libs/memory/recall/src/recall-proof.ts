import { recordIdSchema } from '@opencrane/events-fields/ids';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { MemoryRefused } from '@opencrane/memory';

const referenceSchema = z.tuple([recordIdSchema, z.int().positive()]);
const proofSchema = z.tuple([z.string(), z.array(referenceSchema).max(20)]);
type Dependency = { scopeId: string; memoryId: string; revision: number };
type Fact = { memoryId: string; revision: number; reason?: string };

/** Tie a reply to the same member, assistant, computer, turn and loaded input. */
function threadBinding(context: MemoryContext, inputGeneration: string) {
  return JSON.stringify([context.silo, context.requester, context.assistant,
    context.computer, context.generation, context.conversation, context.turn,
    context.thread, context.contentAccess, context.scopes, inputGeneration]);
}
/** Use a separate signing prefix so another kind of token cannot stand in for this proof. */
function signature(secret: string, encoded: string) {
  const hash = createHmac('sha256', secret);
  hash.update(`memory-recall:${encoded}`);
  return hash.digest();
}
/** Exclude notices about facts that were withheld from the assistant. */
function usableFact(fact: Fact) {
  return fact.reason === undefined;
}
/** Identify the exact revision without copying its text into the proof. */
function reference(fact: Fact) {
  return [fact.memoryId, fact.revision];
}
/** Sign only the revisions returned on this page for the current turn. */
export function recallProof(secret: string, context: MemoryContext, facts: Fact[],
  inputGeneration: string) {
  // Sign only returned references. Keep fact text out of the proof and persistent storage.
  const usable = facts.filter(usableFact);
  const references = usable.map(reference);
  const payload = JSON.stringify([threadBinding(context, inputGeneration), references]);
  const bytes = Buffer.from(payload);
  const encoded = bytes.toString('base64url');
  const signedBytes = signature(secret, encoded);
  const signed = signedBytes.toString('base64url');
  return `${encoded}.${signed}`;
}
/** Reserve space for the largest permitted references before choosing the page size. */
export function recallProofBytes(secret: string, context: MemoryContext, limit: number,
  inputGeneration: string) {
  const largestFact = { memoryId: 'x'.repeat(200), revision: Number.MAX_SAFE_INTEGER };
  const facts: Fact[] = Array<Fact>(limit).fill(largestFact);
  const proof = recallProof(secret, context, facts, inputGeneration);
  return Buffer.byteLength(JSON.stringify({ recallProof: proof })) - 2 + 1;
}
/** Distinguish malformed JSON from a readable proof with invalid fields. */
function readProof(bytes: Buffer)
{
  try
  {
    return proofSchema.safeParse(JSON.parse(bytes.toString()));
  }
  catch (error)
  {
    if (error instanceof SyntaxError)
      throw new MemoryRefused('Recall proof JSON invalid');
    throw error;
  }
}

/** Check the signed page and the turn before accepting any claimed dependencies. */
export function checkRecallProof(secret: string, context: MemoryContext, proof: string,
  dependencies: Dependency[], inputGeneration: string, target?: Dependency) {
  const [encoded, signed, extra] = proof.split('.');
  if (!encoded || !signed || extra !== undefined) {
    throw new MemoryRefused('Recall proof structure invalid');
  }
  const expected = signature(secret, encoded);
  const supplied = Buffer.from(signed, 'base64url');
  if (expected.length !== supplied.length) {
    throw new MemoryRefused('Recall proof signature length invalid');
  }
  if (!timingSafeEqual(expected, supplied)) {
    throw new MemoryRefused('Recall proof signature invalid');
  }
  const bytes = Buffer.from(encoded, 'base64url');
  // Bound decoded input before parsing, including signed payloads with excess whitespace.
  if (bytes.length > 7500) {
    throw new MemoryRefused('Recall proof byte limit exceeded');
  }
  const parsed = readProof(bytes);
  if (!parsed.success) {
    throw new MemoryRefused('Recall proof payload invalid');
  }
  const [binding, references] = parsed.data;
  if (binding !== threadBinding(context, inputGeneration)) {
    throw new MemoryRefused('Recall proof thread mismatch');
  }
  if (target) {
    const { memoryId, revision } = target;
    /** Require the changed fact to be one of the revisions the assistant saw. */
    function matchesTarget(reference: z.infer<typeof referenceSchema>) {
      return reference[0] === memoryId && reference[1] === revision;
    }
    if (!references.some(matchesTarget)) {
      throw new MemoryRefused();
    }
  }
  // Allow an empty Remember only after checking the signature and complete turn identity.
  if (dependencies.length === 0 && (references.length > 0 || context.operation !== 'remember')) {
    throw new MemoryRefused('Recall proof dependencies missing');
  }
  checkReturnedReferences(context, references, dependencies);
}
/** Require every returned revision to appear among the command’s dependencies. */
function checkReturnedReferences(context: MemoryContext,
  references: z.infer<typeof referenceSchema>[], dependencies: Dependency[]) {
  for (const dependency of dependencies) {
    if (dependency.scopeId !== context.scopes[0]) {
      throw new MemoryRefused('Recall proof dependency scope mismatch');
    }
  }
  if (references.length === 0 && dependencies.length > 0) {
    throw new MemoryRefused('Recall proof dependency not returned');
  }
  for (const reference of references) {
    /** Keep two revisions of the same fact distinct. */
    function matches(saved: typeof dependencies[number]) {
      return saved.memoryId === reference[0] && saved.revision === reference[1];
    }
    if (!dependencies.some(matches)) {
      throw new MemoryRefused('Recall proof dependency not returned');
    }
  }
}
