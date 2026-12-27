import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { readFacts, writeFacts } from '@opencrane/events-grants/changes';
import { z } from 'zod';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { readEvents } from '@opencrane/projections/runner';
import { currentMembership } from '@opencrane/people-ownership/state';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { onboardingCompletedDataSchema } from '@opencrane/events-agents-onboarding';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { grantStream } from '@opencrane/authz/members';
import { registerHandler } from '@opencrane/handlers/registration';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { models } from '@opencrane/models-pricing';
import { data } from '@opencrane/events-envelope/fields';

function defaultGrantee(trigger: EventEnvelope) {
  const member = trigger.type === 'member.joined' || trigger.type === 'silo.owner_bootstrapped';
  const field = member ? 'memberId' : 'assistantId';
  const granteeId = z.string().parse(data(trigger)[field]);
  const granteeKind = member ? 'member' : 'assistant';
  return { resourceType: 'model', granteeId, granteeKind };
}

/** One command, one conditional append; existing grants and revocations win. */
async function seedGrant(store: EventStore, trigger: EventEnvelope, resourceId: string,
  explicit?: { resourceType: string; granteeId: string; granteeKind: string }) {
  const target = explicit ?? defaultGrantee(trigger);
  const { granteeId, resourceType, granteeKind } = target;
  if (typeof granteeId !== 'string') throw new Error('Missing model grantee');
  const subject = grantStream(resourceType, resourceId);
  const rows = await history(store, subject, trigger.silo);
  function matchesGrantee(row: typeof rows[number]) {
    const previous = data(row.event);
    if (previous['granteeId'] !== granteeId) return false;
    // Keep old revocations denying every matching id when reactions run again.
    if (row.event.type === 'grant.revoked' && previous['granteeKind'] === undefined) return true;
    return previous['granteeKind'] === granteeKind;
  }
  if (rows.some(matchesGrantee)) return;
  const identity = [trigger.silo, resourceType, granteeKind, granteeId, resourceId];
  const digest = sha256HexOfJson(identity);
  const id = `initial-model-grant-${digest}`;
  let grantedBy = 'installation';
  if (explicit && trigger.principal) grantedBy = trigger.principal.id;
  const event = envelope(trigger.silo, subject, 'grant.given', {
    resourceType, resourceId, granteeId, granteeKind,
    grantedBy,
  }, id);
  const result = await store.append({ event, expectedSequence: rows.at(-1)?.sequence ?? 0 });
  if (result.status !== 'appended') throw new Error('Initial model grant append failed; retry the reaction');
}

/** Apply grants when a member joins, an assistant is created or onboarding finishes. */
export function modelGrantHandler(store: EventStore) {
  /** Apply the grants for this event and skip members who have since left. */
  async function seedSelection(event: EventEnvelope) {
    if (event.type === OnboardingEventType.Completed) {
      await seedPersonalMemory(store, event);
      return;
    }
    let memberId: string | undefined;
    if (['member.joined', 'silo.owner_bootstrapped'].includes(event.type)) {
      memberId = z.string().parse(data(event)['memberId']);
    } else if (event.type === 'assistant.created' && data(event)['kind'] === 'personal') {
      memberId = z.string().parse(data(event)['ownerId']);
    }
    if (memberId) {
      const membership = await history(store, `member-${memberId}`, event.silo);
      function changesMembership(row: typeof membership[number]) {
        return ['member.joined', 'silo.owner_bootstrapped', 'member.role_changed',
          'member.removed'].includes(row.event.type);
      }
      const memberFacts = membership.filter(changesMembership);
      if (memberFacts.at(-1)?.event.type === 'member.removed') {
        return;
      }
    }
    if (event.type === 'assistant.created' && data(event)['kind'] === 'team') {
      const shared = assistantCreatedDataSchema.parse(event.data);
      // Old team events with no explicit selection grant nothing; ownership is not tool authority.
      for (const grant of shared.grants ?? []) {
        const assistant = { resourceType: grant.resourceType,
          granteeId: shared.assistantId, granteeKind: 'assistant' };
        const group = { resourceType: grant.resourceType,
          granteeId: shared.ownerId, granteeKind: 'team' };
        await seedGrant(store, event, grant.resourceId, assistant);
        await seedGrant(store, event, grant.resourceId, group);
      }
      return;
    }
    function activeModel(model: typeof models[number]) {
      return !model.retired;
    }
    const activeModels = models.filter(activeModel);
    for (const model of activeModels) {
      await seedGrant(store, event, model.id);
    }
    if (event.type === 'assistant.created') {
      await seedPersonalMemory(store, event);
    }
  }
  return registerHandler('seed-model-grants', seedSelection);
}

/** Run once during upgrade, with writers stopped; safe to resume after failure. */
export async function migrateModelGrants(store: EventStore, silo: string) {
  const head = await store.head();
  const entities = new Map<string, EventEnvelope>();
  if (!head) {
    return;
  }
  for await (const { event } of readEvents(store, 1, head)) {
    if (event.silo !== silo) {
      throw new Error('Model grant migration silo mismatch');
    }
    const createsGrantee = event.type === 'member.joined'
      || event.type === 'silo.owner_bootstrapped' || event.type === 'assistant.created';
    if (createsGrantee) {
      entities.set(event.subject, event);
    }
    if (event.type === 'member.removed') {
      entities.delete(event.subject);
    }
  }
  const handler = modelGrantHandler(store);
  function refuseSql() {
    return Promise.reject(new Error('Model grants cannot write SQL'));
  }
  const noSql = { query: refuseSql };
  for (const event of entities.values()) {
    await handler.handle(event, noSql);
  }
}

type MemoryOnboarding = { completed: boolean };

function emptyMemoryOnboarding(): MemoryOnboarding {
  return { completed: false };
}

/** Count completion only when the saved event belongs to this member's own stream. */
function addMemoryOnboarding(state: MemoryOnboarding, row: StoredEvent) {
  if (row.event.type !== OnboardingEventType.Completed) {
    return;
  }
  if (!parseEventByType(row.event).success) {
    throw new Error('Invalid onboarding completion');
  }
  const completed = onboardingCompletedDataSchema.parse(row.event.data);
  if (row.event.subject !== `personal-${completed.memberId}`) {
    throw new Error('Memory onboarding member mismatch');
  }
  state.completed = true;
}

function completedMemoryOnboarding(state: MemoryOnboarding) {
  return state.completed;
}

const memoryOnboarding: SummaryKind<MemoryOnboarding> = {
  name: 'memory-onboarding', keep: 64,
  empty: emptyMemoryOnboarding, add: addMemoryOnboarding,
};

/**
 * Grant personal Memory access after welcome. Check both events because the member
 * may finish before the assistant exists. Grant the assistant access once it exists.
 */
async function seedPersonalMemory(store: EventStore, trigger: EventEnvelope) {
  let memberId: string;
  if (trigger.type === OnboardingEventType.Completed) {
    if (!parseEventByType(trigger).success) {
      throw new Error('Invalid onboarding completion');
    }
    memberId = onboardingCompletedDataSchema.parse(trigger.data).memberId;
  } else {
    const assistant = assistantCreatedDataSchema.parse(trigger.data);
    if (assistant.kind !== 'personal') {
      return;
    }
    memberId = assistant.ownerId;
    if (assistant.assistantId !== personalAssistantId(trigger.silo, memberId)) {
      return;
    }
  }
  const deadline = store.clock.now() + 10_000;
  const completed = await readStreamSummary(store, trigger.silo, `personal-${memberId}`,
    memoryOnboarding, deadline, completedMemoryOnboarding);
  if (!completed) {
    return;
  }
  const membership = await currentMembership(store, trigger.silo, memberId, undefined, deadline);
  if (!membership.role) {
    return;
  }
  const resources = [
    { resourceType: 'mcp_server', resourceId: 'memory' },
    { resourceType: readFacts, resourceId: memoryScopeId(trigger.silo, 'person', memberId) },
    { resourceType: writeFacts, resourceId: memoryScopeId(trigger.silo, 'person', memberId) },
  ];
  const member = { granteeId: memberId, granteeKind: 'member' };
  const assistantId = personalAssistantId(trigger.silo, memberId);
  const assistantSubject = `assistant-${assistantId}`;
  const assistantPosition = await store.head(assistantSubject, deadline);
  let hasOwnAssistant = false;
  if (assistantPosition > 0) {
    const request = { silo: trigger.silo, subject: assistantSubject,
      type: 'assistant.created', deadline };
    const created = await readFirstEvent(store, request);
    const assistant = assistantCreatedDataSchema.parse(created.event.data);
    hasOwnAssistant = assistant.kind === 'personal' && assistant.ownerId === memberId &&
      assistant.assistantId === assistantId;
  }
  for (const resource of resources) {
    const memberGrant = { ...resource, ...member };
    await seedGrant(store, trigger, resource.resourceId, memberGrant);
    if (hasOwnAssistant) {
      const assistant = { ...resource, granteeId: assistantId, granteeKind: 'assistant' };
      await seedGrant(store, trigger, resource.resourceId, assistant);
    }
  }
}
