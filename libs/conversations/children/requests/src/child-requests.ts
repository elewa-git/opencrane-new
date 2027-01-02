/**
 * @file Take a side conversation from review to a saved request and then to a created chat.
 *
 * The server's child routes and the recovery worker call these steps. Each one checks access again
 * and can be repeated safely after a lost reply.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { chatHistory } from '@opencrane/conversations-writes';
import type {
  ChildRequestInput, ChildRequestOptions as Options, ChildWrite,
} from './child-requests.types.ts';
import { ChildRequestChanged, ChildRequestRace, refused } from './child-request-refusals.logic.ts';
import { stageId, load } from './child-request-source.procedure-step.ts';
import { check } from './child-request-access.procedure-step.ts';
import { savedIntent, verifySaved, childCreation, verifyCreation } from './saved-child-request.logic.ts';
import type { Loaded } from './models/loaded-request.model.ts';
/** Record the exact people and joins the requester is about to share with. */
async function review(options: Options, memberId: string, loaded: Loaded, writing = true) {
  const { input, source } = loaded;
  const audience = [...input.participantIds].sort();
  if (!audience.includes(memberId) || new Set(audience).size !== audience.length) refused();
  const checked = await check(options, memberId, loaded, audience, writing);
  const candidate = { conversationId: input.conversationId,
    sourceMessageId: input.sourceMessageId, sourcePosition: source.sequence,
    requestId: input.requestId, childConversationId: stageId(options, input, 'child'),
    firstInputId: stageId(options, input, 'child-input'), createdBy: memberId,
    assistantId: input.assistantId, payingGroupId: input.payingGroupId,
    allowanceBoundCents: input.allowanceBoundCents, initialJoins: checked.initialJoins };
  const data = childRequestedDataSchema.parse(candidate);
  return { data, fresh: checked.fresh };
}
/** Show the proposed side chat without starting work or saving a request. */
export async function reviewChildRequest(options: Options, memberId: string, value: ChildRequestInput) {
  const loaded = await load(options, memberId, value);
  const reviewed = await review(options, memberId, loaded, false);
  return reviewed.data;
}
/** Check permission at publication and verify the result at its saved position. */
export async function save(options: Options, memberId: string, write: ChildWrite) {
  const { id, subject, type, data, sequence, fresh, verify = verifySaved, checkAccess } = write;
  if (!fresh) throw new Error('Child write check unavailable');
  const event = serverEvent({ id, commandId: id, subject, type, data, silo: options.silo,
    principal: { kind: 'human' as const, id: memberId } });
  await fresh();
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: fresh.deadline, checkAccess: checkAccess ?? fresh };
  const result = await options.store.append(command);
  if (result.status === 'conflict') throw new ChildRequestRace('Child request changed');
  if (result.status !== 'appended') throw new Error('Child request outcome unavailable');
  const row = await readEventAt(options.store, subject, result.sequence, performance.now() + 10_000);
  if (!row) throw new Error('Child request outcome unavailable');
  verify(row, event);
  return row;
}
/** Save the reviewed choices once and recognise a lost reply. */
export async function requestChild(options: Options, memberId: string, value: ChildRequestInput,
  expected?: ChildRequest) {
  const loaded = await load(options, memberId, value);
  if (loaded.intent) {
    const saved = savedIntent(options, memberId, loaded);
    await check(options, memberId, loaded, [memberId]);
    return saved.row;
  }
  const reviewed = await review(options, memberId, loaded);
  if (expected && !isDeepStrictEqual(reviewed.data, expected)) {
    throw new ChildRequestChanged('Child review changed');
  }
  const write: ChildWrite = {
    id: stageId(options, loaded.input, 'child-intent'),
    subject: `conversation-${loaded.input.conversationId}`,
    type: 'conversation.child_requested',
    data: reviewed.data,
    sequence: loaded.sequence,
    fresh: reviewed.fresh,
  };
  return save(options, memberId, write);
}
/** Create a side chat from the original joins or confirm its earlier creation. */
export async function createRequestedChild(options: Options, memberId: string, value: ChildRequestInput) {
  const loaded = await load(options, memberId, value);
  const intent = savedIntent(options, memberId, loaded);
  const data = intent.data;
  const childRows = await chatHistory(options.store, options.silo, data.childConversationId);
  const created = childCreation(intent);
  const id = stageId(options, loaded.input, 'child-created');
  const subject = `conversation-${data.childConversationId}`;
  const checked = await check(options, memberId, loaded, [memberId]);
  const previous = childRows[0];
  if (previous) {
    verifyCreation(options, memberId, loaded, intent, previous);
    return previous;
  }
  const write: ChildWrite = {
    id, subject, type: 'conversation.created', data: created, sequence: 0, fresh: checked.fresh,
  };
  return save(options, memberId, write);
}
