/** @file Bind returned fact revisions to the private turn before accepting an assistant change. */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import { MemoryTool } from '@opencrane/events-memory-recall/server';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';

import type { Dependency, RecallClaim, Selected } from './recall-references.types.ts';

const maximumReferences = 20;
const maximumIdentifierLength = 200;
const maximumProofBytes = 7_500;
const revision = z.int();
const referenceSchema = z.tuple([recordIdSchema, revision.positive()]);
const references = z.array(referenceSchema);
const proofSchema = z.tuple([z.string(), references.max(maximumReferences)]);

/** Tie a reply to the same member, assistant, computer, turn and loaded input. */
function threadBinding(context: MemoryContext, inputGeneration: string)
{
  return JSON.stringify([context.silo, context.requester, context.assistant,
    context.computer, context.generation, context.conversation, context.turn,
    context.thread, context.contentAccess, context.scopes, inputGeneration]);
}

/** Use a separate signing prefix so another kind of token cannot stand in for this proof. */
function signature(secret: string, encoded: string)
{
  const hash = createHmac('sha256', secret);
  hash.update(`memory-recall:${encoded}`);
  return hash.digest();
}

/** Exclude notices about facts that were withheld from the assistant. */
function usableFact(fact: Selected)
{
  return fact.reason === undefined;
}

/** Identify the exact revision without copying its text into the proof. */
function reference(fact: Selected)
{
  return [fact.memoryId, fact.revision];
}

/** Sign only the revisions returned on this page for the current turn. */
export function recallProof(secret: string, context: MemoryContext, facts: Selected[],
  inputGeneration: string)
{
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
  inputGeneration: string)
{
  const largestId = 'x'.repeat(maximumIdentifierLength);
  const largestFact = { memoryId: largestId, revision: Number.MAX_SAFE_INTEGER };
  const rows = Array<Selected>(limit);
  const facts = rows.fill(largestFact);
  const proof = recallProof(secret, context, facts, inputGeneration);
  // Replace the two braces of this single-field object with one separator in the reply.
  const encoded = JSON.stringify({ recallProof: proof });
  return Buffer.byteLength(encoded) - 2 + 1;
}

/** Distinguish malformed JSON from a readable proof with invalid fields. */
function readProof(bytes: Buffer)
{
  try
  {
    const payload = bytes.toString();
    return proofSchema.safeParse(JSON.parse(payload));
  }
  catch (error)
  {
    if (error instanceof SyntaxError)
      throw new MemoryRefused('Recall proof JSON invalid', { cause: error });
    throw error;
  }
}

/** Check the signed page and the turn before accepting any claimed dependencies. */
export function checkRecallProof(secret: string, context: MemoryContext, proof: string,
  dependencies: Dependency[], claim: RecallClaim)
{
  const { inputGeneration, target } = claim;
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
  if (bytes.length > maximumProofBytes) {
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
    function matchesTarget(reference: z.infer<typeof referenceSchema>)
    {
      return reference[0] === memoryId && reference[1] === revision;
    }
    if (!references.some(matchesTarget)) {
      throw new MemoryRefused();
    }
  }
  // Allow an empty Remember only after checking the signature and complete turn identity.
  if (dependencies.length === 0 && (references.length > 0 || context.operation !== MemoryTool.Remember)) {
    throw new MemoryRefused('Recall proof dependencies missing');
  }
  checkReturnedReferences(context, references, dependencies);
}

/** Require every returned revision to appear among the command’s dependencies. */
function checkReturnedReferences(context: MemoryContext,
  references: z.infer<typeof referenceSchema>[], dependencies: Dependency[])
{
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
    function matches(saved: typeof dependencies[number])
    {
      return saved.memoryId === reference[0] && saved.revision === reference[1];
    }
    if (!dependencies.some(matches)) {
      throw new MemoryRefused('Recall proof dependency not returned');
    }
  }
}
