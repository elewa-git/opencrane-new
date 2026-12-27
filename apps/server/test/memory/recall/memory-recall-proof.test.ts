/** @file Check that only the exact revisions returned to a private turn can support a change. */

import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { expect, it } from 'vitest';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { MemoryRefused } from '@opencrane/memory';
import { checkRecallProof, recallProof, recallProofBytes } from '@opencrane/memory-recall/proof';

import { MemoryTool } from '../mcp/examples.ts';

const dependencyMissing = 'Recall proof dependency not returned';
const dependencyScopeMismatch = 'Recall proof dependency scope mismatch';
const missingReferences = 'Recall proof dependencies missing';
const threadMismatch = 'Recall proof thread mismatch';
const proofStructureInvalid = 'Recall proof structure invalid';
const secret = 'test-only-recall-proof-secret';
const context: MemoryContext = { silo: 'test', requester: 'alice', assistant: 'assistant',
  computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
  thread: 'thread', operation: MemoryTool.Remember, scopes: ['a'.repeat(64)], contentAccess: 'private',
  bodyDigest: 'b'.repeat(64), callId: 'call',
  dispatch: { permitDigest: 'a'.repeat(64), backendGeneration: 'memory-instance',
    schemaDigest: 'b'.repeat(64), policyRevision: 1 },
  requestId: '11111111-1111-4111-8111-111111111111', contextPosition: 1, iat: 1, exp: 3 };
const fact = { memoryId: 'fact', revision: 1 };
const scopeId = context.scopes[0];
assert.ok(scopeId);
const dependency = { scopeId, ...fact };
const inputGeneration = 'saved-input';
const proof = recallProof(secret, context, [fact], inputGeneration);

/** Check the precise refusal for this saved proof. */
function expectRefusal(verify: () => void, reason: string)
{
  const refusal = expect(verify);
  refusal.toThrow(reason);
}

/** Delay proof verification until the caller can inspect its result or refusal. */
function check(value: string, selected = context, dependencies = [dependency])
{
  const claim = { inputGeneration };
  return function verify()
  {
    checkRecallProof(secret, selected, value, dependencies, claim);
  };
}

function completeEvidence()
{
  assert.doesNotThrow(check(proof));
  const earlier = { ...dependency, memoryId: 'earlier-page' };
  assert.doesNotThrow(check(proof, context, [earlier, dependency]));
}

it('accepts a page proof within the full loaded dependency set', completeEvidence);

function checkedEmptyRecall()
{
  const emptyProof = recallProof(secret, context, [], inputGeneration);
  assert.doesNotThrow(check(emptyProof, context, []));
  expectRefusal(check(emptyProof, context, [dependency]), dependencyMissing);
  expectRefusal(check(proof, context, []), missingReferences);
  const anotherRequester = { ...context, requester: 'bob' };
  expectRefusal(check(emptyProof, anotherRequester, []), threadMismatch);
  const staleProof = recallProof(secret, context, [], 'another-input');
  expectRefusal(check(staleProof, context, []), threadMismatch);
}

it('accepts only a checked empty Recall for an empty Remember dependency set', checkedEmptyRecall);

function hmac()
{
  const [encoded, signed] = proof.split('.');
  assert.ok(encoded && signed);
  const wrong = Buffer.from(signed, 'base64url');
  const first = wrong[0];
  assert.ok(first !== undefined);
  wrong[0] = first ^ 1;
  const forged = `${encoded}.${wrong.toString('base64url')}`;
  const [, signature] = forged.split('.');
  assert.ok(signature);
  const decoded = Buffer.from(signature, 'base64url');
  assert.equal(decoded.length, 32);
  expectRefusal(check(forged), 'Recall proof signature invalid');
}

it('refuses a wrong HMAC with the same decoded length', hmac);

function signatureLength()
{
  const [encoded] = proof.split('.');
  assert.ok(encoded);
  const shortened = Buffer.alloc(31);
  const signed = shortened.toString('base64url');
  expectRefusal(check(`${encoded}.${signed}`), 'Recall proof signature length invalid');
}

it('refuses a signature with the wrong decoded length', signatureLength);

const bindings = [
  { silo: 'other' }, { requester: 'bob' }, { assistant: 'other' }, { computer: 'other' },
  { generation: 2 }, { conversation: 'other' }, { turn: 'other' }, { thread: 'other' },
  { contentAccess: 'shared_only' }, { scopes: ['c'.repeat(64)] },
];
function refusesBinding(changed: typeof bindings[number])
{
  const selected = Object.assign({}, context, changed);
  expectRefusal(check(proof, selected), threadMismatch);
}

it.each(bindings)('binds recalled references independently to %j', refusesBinding);

function refusesPlaceholder(reason: string)
{
  const unavailable = { ...fact, reason };
  const excludedProof = recallProof(secret, context, [unavailable], inputGeneration);
  expectRefusal(check(excludedProof), dependencyMissing);
}

it.each(['page_limit', 'destroyed', 'quarantined'])('excludes %s references', refusesPlaceholder);

function structure()
{
  expectRefusal(check(`${proof}.extra`), proofStructureInvalid);
  expectRefusal(check(proof, context, []), missingReferences);
  expectRefusal(check('.signature'), proofStructureInvalid);
  expectRefusal(check('payload.'), proofStructureInvalid);
}

it('refuses extra proof segments and empty lineage', structure);
const dependencies = [
  { selected: { ...dependency, scopeId: 'c'.repeat(64) },
    reason: dependencyScopeMismatch },
  { selected: { ...dependency, revision: 2 }, reason: dependencyMissing },
  { selected: { ...dependency, memoryId: 'unreturned' },
    reason: dependencyMissing },
];
function refusesDependency(testCase: typeof dependencies[number])
{
  expectRefusal(check(proof, context, [testCase.selected]), testCase.reason);
}

it.each(dependencies)('checks dependency scope, id and revision independently: %j',
  refusesDependency);

/** Sign the exact wire example before exercising the separate decoder. */
function signText(payload: string)
{
  const bytes = Buffer.from(payload);
  const encoded = bytes.toString('base64url');
  const hash = createHmac('sha256', secret);
  hash.update(`memory-recall:${encoded}`);
  return `${encoded}.${hash.digest('base64url')}`;
}
type ReturnedRevision = [string, number];
type InvalidPayload = [string, ReturnedRevision[], string?];

function signPayload(payload: InvalidPayload)
{
  return signText(JSON.stringify(payload));
}

function invalidJson()
{
  expectRefusal(check(signText('{')), 'Recall proof JSON invalid');
}

it('refuses signed invalid JSON', invalidJson);

const binding = JSON.stringify([context.silo, context.requester, context.assistant,
  context.computer, context.generation, context.conversation, context.turn,
  context.thread, context.contentAccess, context.scopes]);
const tooMany = Array<ReturnedRevision>(21);
const invalidPayloads: InvalidPayload[] = [
  [binding, tooMany.fill(['fact', 1])],
  [binding, [['fact', 1], ['x'.repeat(201), 1]]],
  [binding, [['fact', 1], ['other', 0]]],
  [binding, [['fact', 1], ['other', 1.5]]],
  [binding, [['fact', 1]], 'extra'],
];
function refusesPayload(payload: InvalidPayload)
{
  expectRefusal(check(signPayload(payload)), 'Recall proof payload invalid');
}
const payloadCases = invalidPayloads.map(wrapPayload);
it.each(payloadCases)('refuses a signed payload outside its bounds: %j',
  refusesPayload);
/** Pass a single tuple to each table-driven proof check. */
function wrapPayload(payload: InvalidPayload): [InvalidPayload]
{
  return [payload];
}

function decodedBounds()
{
  const payload = JSON.stringify([binding, [['fact', 1]]]);
  const padded = payload + ' '.repeat(8192);
  const oversized = signText(padded);
  expectRefusal(check(oversized), 'Recall proof byte limit exceeded');
}

it('bounds decoded proof bytes even with valid JSON and bindings', decodedBounds);

function refusesInputGeneration()
{
  const stale = recallProof(secret, context, [fact], 'another-input');
  expectRefusal(check(stale), threadMismatch);
}

it('refuses a valid signature for another input generation', refusesInputGeneration);

function exactProofBytes()
{
  const generation = 'x'.repeat(200);
  const largest = { memoryId: 'x'.repeat(200), revision: Number.MAX_SAFE_INTEGER };
  const page = Array<typeof largest>(20);
  const facts = page.fill(largest);
  const signed = recallProof(secret, context, facts, generation);
  const withoutProof = Buffer.byteLength(JSON.stringify({ facts }));
  const withProof = Buffer.byteLength(JSON.stringify({ facts, recallProof: signed }));
  const reserved = recallProofBytes(secret, context, 20, generation);
  assert.equal(reserved, withProof - withoutProof);
}

it('reserves the exact proof field bytes including the saved input generation', exactProofBytes);

function refusesOtherTargetRevision(operation: typeof MemoryTool.Correct | typeof MemoryTool.Forget)
{
  const selectedContext = { ...context, operation };
  const oldReference = { ...dependency, revision: 1 };
  const target = { ...dependency, revision: 2 };
  // Include both revisions so the separate returned-reference check accepts either proof.
  const loaded = [oldReference, target];
  const currentProof = recallProof(secret, selectedContext, [target], inputGeneration);
  const claim = { inputGeneration, target };
  checkRecallProof(secret, selectedContext, currentProof, loaded, claim);

  const oldProof = recallProof(secret, selectedContext, [oldReference], inputGeneration);
  function checkOldProof()
  {
    checkRecallProof(secret, selectedContext, oldProof, loaded, claim);
  }
  assert.throws(checkOldProof, MemoryRefused);
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'requires the exact %s target revision even when both revisions are dependencies',
  refusesOtherTargetRevision);
