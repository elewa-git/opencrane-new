/** @file Check the personal payer chosen at turn admission without replaying the full budget. */

import assert from 'node:assert/strict';
import { afterEach, expect, it } from 'vitest';

import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { countReads, event as fixtureEvent, expectNoWholeReads, natsFixture } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

import { ActorId, AssistantKind, SharedEvent, WorkStatus } from './conversations/examples.ts';

const wholeOrganisation = 'global';
const payingGroup = 'paying_group';
const budgetStream = 'budget-test';
const limitCents = 20_000;
const periodCount = 497;
const newRowLimit = 2;

let nats: Awaited<ReturnType<typeof natsFixture>>;
/** Release the temporary event store even when admission fails. */
async function close()
{
  await nats?.close();
}
afterEach(close);

/** Remove the member-only field from a non-membership test event. */
function event(id: string, subject: string, type: string)
{
  const base = fixtureEvent(id, subject, type);
  const data: Record<string, EventPayload[string]> = { ...base.data };
  delete data['memberId'];
  return { ...base, data };
}
/** Set a limit and optionally replace the default group for future personal turns. */
function ceiling(id: string, scope: string, defaultPayingGroupId?: string): EventEnvelope
{
  const base = event(id, budgetStream, 'budget.ceiling_set');
  return { ...base, data: { scope, ceilingCents: limitCents, setBy: ActorId.Alice,
    ...(scope === wholeOrganisation ? { dailyCeilingCents: limitCents } : { scopeId: 'group' }),
    ...(defaultPayingGroupId ? { defaultPayingGroupId } : {}) } };
}
/** Start a new personal conversation under the saved limits. */
async function start(id: string)
{
  const conversationId = `chat-${id}`;
  const created = event(`created-${id}`, `conversation-${conversationId}`, SharedEvent.ConversationCreated);
  const message = event(id, created.subject, SharedEvent.MessagePosted);
  await nats.seed([
    { ...created, data: { ...created.data, conversationId, assistantId: 'assistant', createdBy: ActorId.Alice } },
    { ...message, data: { ...message.data, conversationId, authorId: ActorId.Alice } },
  ]);
  const context = { silo: 'test', assistantId: 'assistant', computerId: 'computer' };
  const input = { conversationId, turnId: id, threadId: `thread-${id}`, status: WorkStatus.Started };
  return turnCommand(nats.store, context, input);
}
/** Compare the selected group and the number of events read since the previous turn. */
async function usesLatestMatchingDefaultWithoutOldBudgetReads()
{
  nats = await natsFixture();
  await seedAssistant();
  await nats.seed([ceiling('first', wholeOrganisation, 'first')]);
  const events: EventEnvelope[] = [];
  for (let index = 0; index < periodCount; index++) {
    events.push(event(`period-${index}`, budgetStream, 'budget.period_started'));
  }
  events.push(ceiling('second', wholeOrganisation, 'second'), ceiling('group', payingGroup));
  await nats.seed(events);
  const first = expect(await start('warm'));
  first.toMatchObject({ payingGroupId: 'second' });
  await nats.seed([ceiling('third', wholeOrganisation, 'third'), ceiling('no-default', wholeOrganisation)]);
  const reads = countReads(nats.store);
  const measured = expect(await start('measured'));
  measured.toMatchObject({ payingGroupId: 'third' });
  /** Count only reads used to find the current payer. */
  function isBudgetRead(call: (typeof reads.calls)[number])
  {
    return call.subject === budgetStream;
  }
  const budgetReads = reads.calls.filter(isBudgetRead);
  expectNoWholeReads(budgetReads);
  let rows = 0;
  for (const call of budgetReads)
    rows += call.rows;
  assert.ok(rows <= newRowLimit);
}
it('uses the newest matching personal payer and reads at most two new budget rows on 500 events',
  usesLatestMatchingDefaultWithoutOldBudgetReads);

/** Give the member an assistant with a ready Computer. */
async function seedAssistant()
{
  const joined = fixtureEvent('joined', 'member-alice', SharedEvent.MemberJoined);
  joined.data = { ...joined.data, memberId: ActorId.Alice };
  await nats.seed([joined,
    { ...event('assistant', 'assistant-assistant', SharedEvent.AssistantCreated),
      data: { assistantId: 'assistant', ownerId: ActorId.Alice, kind: AssistantKind.Personal } },
    { ...event('ready', 'computer-assistant', SharedEvent.ComputerReady),
      data: { assistantId: 'assistant', computerId: 'computer', generation: 1 } },
  ]);
}
/** Reject a personal turn when only a group has a configured limit. */
async function refusesMissingDefault()
{
  nats = await natsFixture();
  await seedAssistant();
  await nats.seed([ceiling('scoped', payingGroup), ceiling('global', wholeOrganisation)]);
  const refusal = expect(start('missing')).rejects;
  await refusal.toThrow(
    'Paying group unavailable; configure the installation default');
}
it('keeps the personal admission refusal when no global default has been configured',
  refusesMissingDefault);
