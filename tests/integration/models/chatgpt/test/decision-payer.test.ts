import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { event } from '@opencrane/nats-broker-fixture';
import { modelAdmission } from '@opencrane/models-decisions-model-admission/model-admission';
import { modelAdmissionFixture } from '@opencrane/models-requests-fixture/admission';

const body = { model: 'gpt-6.1-sol', input: 'Say hello.', stream: true, max_output_tokens: 2000 };
const raw = JSON.stringify(body);
const conversationId = 'private';
const turnId = 'turn';
const saved = event(turnId, 'conversation-private', 'message.posted');
const differentPayer = 'Turn payer changed';

/** Release the in-memory permission service before setting up a different requester. */
function restoreChecks()
{
  vi.restoreAllMocks();
}

afterEach(restoreChecks);

/** Do not silently fall back to organisation payment if a saved reference is malformed. */
async function checksPayerBeforePlan()
{
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, { privateChat: true });
  const principal = { kind: 'human' as const, id: 'bob' };
  for (const chatGptPlanRef of [null, false, 7, ['plan'], { other: 'plan' }])
  {
    const data = { conversationId, chatGptPlanRef };
    const message = { event: { ...saved, principal, data }, sequence: 1 };
    const conversation = [...request.conversation, message];
    const check = modelAdmission(actor, binding, identity, { ...request, conversation });
    await expect(check).rejects.toThrow(differentPayer);
  }
  expect(actor.state.reservations).toHaveLength(0);
}

it('refuses malformed plan references omitted by the saved start', checksPayerBeforePlan);

/** A mismatched requester must be refused before interpreting the matching saved reference. */
async function checksRequesterBeforeReference()
{
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, { privateChat: true });
  const chatGptPlanRef = false;
  const data = { conversationId, turnId, payingGroupId: 'sales', chatGptPlanRef };
  const turn = { ...request.turn, event: { ...request.turn.event, data } };
  for (const id of ['alice', 'bob'])
  {
    const principal = { kind: 'human' as const, id };
    const message = { event: { ...saved, principal, data }, sequence: 1 };
    const conversation = [...request.conversation, message];
    const check = modelAdmission(actor, binding, identity, { ...request, conversation, turn });
    if (id === 'alice')
      await expect(check).rejects.toThrow('Personal plan requester mismatch');
    else
      await expect(check).rejects.toThrow(z.ZodError);
  }
  expect(actor.state.reservations).toHaveLength(0);
}

it('checks the requester before interpreting a saved reference', checksRequesterBeforeReference);

/** Preserve the original missing payer refusal without coercing ids or changing the turn. */
async function refusesMissingPayer()
{
  const { actor, binding, identity, request } = await modelAdmissionFixture(raw, { privateChat: true });
  for (const payingGroupId of [undefined, null, 7, false])
  {
    const data = { conversationId, turnId, payingGroupId };
    const turn = { ...request.turn, event: { ...request.turn.event, data } };
    const check = modelAdmission(actor, binding, identity, { ...request, turn });
    const message = 'Paying group unavailable; ask an Owner or Admin to configure work attribution';
    await expect(check).rejects.toThrow(message);
  }
  expect(actor.state.reservations).toHaveLength(0);
}

it('refuses an absent or malformed team before model admission', refusesMissingPayer);
