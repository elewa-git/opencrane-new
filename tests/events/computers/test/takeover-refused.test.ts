/** @file Keep refusal records on the view stream free of private desktop and request details. */
import { assert, it } from 'vitest';
import { takeoverRefusedDataSchema } from '@opencrane/events-computers-control/control';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const requesterOnly = 'requester_only';
const privateRefusalText = 'private-reason-canary';

function refusalContract()
{
  const definition = getEventDefinition('takeover.refused');
  assert.isDefined(definition);
  assert.strictEqual(definition.stream, 'view');
  assert.strictEqual(definition.dataSchema, takeoverRefusedDataSchema);

  const valid = {
    attemptId: 'attempt',
    actorId: 'alice',
    conversationId: 'chat',
    inputDigest: 'a'.repeat(64),
    reason: requesterOnly,
  };
  const refusal = definition.dataSchema.safeParse(valid);
  assert.isTrue(refusal.success);

  const invalid = [
    { ...valid, reason: privateRefusalText },
    { ...valid, actorId: 'unsafe identity' },
    { ...valid, conversationId: undefined },
    { ...valid, conversationId: 'unsafe.*' },
    { ...valid, attemptId: 'unsafe.*' },
    { ...valid, inputDigest: 'raw-request-canary' },
    { ...valid, affectedTurnIds: ['private-turn-canary'] },
    { ...valid, computerId: 'private-computer' },
    { ...valid, body: 'private-request-canary' },
  ];
  for (const value of invalid) {
    const parsed = definition.dataSchema.safeParse(value);
    assert.isFalse(parsed.success);
  }
}
it('allows only safe refusal identifiers, a digest and fixed reasons', refusalContract);
