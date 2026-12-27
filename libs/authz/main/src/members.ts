/** @file Apply member relationships to OpenFGA and check access in the bound silo. */

import { z } from 'zod';

import { TeamMembershipEvent, teamCreated } from '@opencrane/events-people-membership';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { createLogger } from '@opencrane/observability';
import { legacyMemberRole } from "@opencrane/events-people-membership/records";
import {
  conversationParticipantIds,
  conversationCreatedDataSchema,
} from "@opencrane/events-conversations-membership";
import {
  ownershipSeededSchema,
  ownershipTransferredSchema,
  ownershipSteppedDownSchema,
} from "@opencrane/events-people-ownership";
import { conversationEventId } from "@opencrane/events-conversations/identity";
import { grantRevokedDataSchema } from "@opencrane/events-grants";
import { handlerSubscriptions } from "@opencrane/events/handlers";
import { parseEventByType } from "@opencrane/events/parse";
import type { EventEnvelope } from "@opencrane/events-envelope/types";
import { registerHandler } from "@opencrane/handlers/registration";

import { checkRoutine, loadRoutineAccess } from './routines.ts';
import { applyRoutine } from './routine-permissions.infra.ts';
import { supersededEvent, removedParticipant, ownerAtTransfer,
  memberEventBeforeOwnershipSeed, requireEarlierRoleChanges } from '@opencrane/authz-backfill';
import { objectId, TupleClient, type Binding, type Tuple } from "./client.ts";

/** Identify which grant to check before a member or assistant can use a resource. */
export const ResourceSubject = {
  /** Check the person who requested this operation. */
  Person: 'person',
  /** Check the assistant separately even when its requester has access. */
  Assistant: 'assistant',
} as const;

type ResourceSubjectKind = typeof ResourceSubject[keyof typeof ResourceSubject];

// The event catalogue validates each event before this handler reads a receipt.
// A particular event carries only some of the fields used across all handlers.
const permissionField = z.string();
const permissionFields = {
  participantId: permissionField,
  teamId: permissionField,
  memberId: permissionField,
  resourceType: permissionField,
  resourceId: permissionField,
  granteeId: permissionField,
  granteeKind: permissionField,
  assistantId: permissionField,
  ownerId: permissionField,
  kind: permissionField,
  providerId: permissionField,
};

/** Read only the requested field at the point its handler needs it. */
function field(event: EventEnvelope, name: keyof typeof permissionFields): string
{
  if (typeof event.data !== 'object' || event.data === null)
    throw new Error('Invalid member data');

  const selected = z.object({ [name]: permissionFields[name] });
  const checked = selected.safeParse(event.data);
  const value = checked.success ? checked.data[name] : undefined;
  if (value === undefined)
    throw new Error('Missing member field');

  return value;
}

/** Give every role membership, and add the matching relationship for owners and admins. */
function roleTuples(user: string, object: string, role: string): Tuple[] {
  const tuples = [{ user, object, relation: "member" }];
  if (role === "owner" || role === "admin") {
    tuples.push({ user, object, relation: `${role}_role` });
  }
  return tuples;
}

/** Compare two relationships by their fields. */
function same(a: Tuple, b: Tuple): boolean {
  return (
    a.user === b.user && a.object === b.object && a.relation === b.relation
  );
}

/** Keep all grants for a resource on one worker key so they stay in order. */
export function grantStream(resourceType: string, resourceId: string): string {
  return `grant-${Buffer.from(JSON.stringify([resourceType, resourceId])).toString('base64url')}`;
}

// Cache only startup or setup bindings so request data cannot grow this map.
const authorisations = new Map<string, ReturnType<typeof createMemberAuthorisation>>();

/**
 * Return the permission checks and event handler for a silo. Pass a store when applying events, so
 * that saved history decides which of two changes is newer. Calls without one share a cached
 * client.
 */
export function memberAuthorisation(binding: Binding,
  store?: Pick<EventStore, 'readStream'>) {
  // Keep the client tied to these values if a caller later changes the binding.
  const cachedBinding = Object.freeze({
    apiUrl: binding.apiUrl,
    storeId: binding.storeId,
    authorizationModelId: binding.authorizationModelId,
    silo: binding.silo,
  } satisfies Binding);
  if (store) {
    return createMemberAuthorisation(cachedBinding, store);
  }
  const key = JSON.stringify(cachedBinding);
  const existing = authorisations.get(key);
  if (existing) return existing;

  const authorisation = createMemberAuthorisation(cachedBinding);
  authorisations.set(key, authorisation);
  return authorisation;
}

/** Use the same permission store to check access and apply events for this silo. */
function createMemberAuthorisation(binding: Binding,
  store?: Pick<EventStore, 'readStream'>) {
  const logger = createLogger('update-openfga');
  /** Check whether OpenFGA already holds the receipt for this event. */
  async function applied(eventId: string) {
    const receipt = { user: object, relation: 'applied',
      object: objectId('projection_event', binding.silo, eventId) };
    return (await client.read(receipt)).length > 0;
  }
  const client = new TupleClient(binding);
  const object = objectId("silo", binding.silo);

  /** Keep the saved participants without undoing a later removal during replay. */
  async function applyConversation(event: EventEnvelope, receipt: Tuple) {
    const conversationId = conversationEventId(event);
    const target = objectId('conversation', binding.silo, conversationId);
    let participantIds: string[];
    let creatorId: string | undefined;
    if (event.type === 'conversation.created') {
      const created = conversationCreatedDataSchema.parse(event.data);
      participantIds = conversationParticipantIds(created);
      if (created.mode === 'group' || 'contextKind' in created) creatorId = created.createdBy;
    } else {
      participantIds = [field(event, 'participantId')];
    }
    const writes: Tuple[] = [receipt];
    const deletes: Tuple[] = [];
    if (event.type === 'conversation.created') {
      writes.push({ user: object, relation: 'silo', object: target });
    }
    if (creatorId) {
      const creator = { user: objectId('person', binding.silo, creatorId),
        relation: 'creator', object: target };
      writes.push(creator);
    }
    for (const participantId of participantIds) {
      if (store && await removedParticipant(store, event, participantId, applied)) {
        continue;
      }
      const participant = {
        user: objectId('person', binding.silo, participantId),
        relation: 'participant', object: target,
      };
      const exists = (await client.read(participant)).length > 0;
      if (!exists && event.type !== 'participant.removed') writes.push(participant);
      if (exists && event.type === 'participant.removed') deletes.push(participant);
    }
    await client.write(writes, deletes);
  }

  /** Require the recorded team before adding or removing one of its members. */
  async function applyTeam(event: EventEnvelope, receipt: Tuple) {
    const teamId = field(event, 'teamId');
    if (event.subject !== `team-${teamId}`) throw new Error('Team subject mismatch');
    const target = objectId('team', binding.silo, teamId);
    if (event.type === teamCreated) {
      await client.write([receipt], []);
      return;
    }
    const tuple = { user: objectId('person', binding.silo, field(event, 'memberId')), relation: 'member', object: target };
    const exists = (await client.read(tuple)).length > 0;
    const additions = [receipt];
    const removals: Tuple[] = [];
    if (!exists && event.type === TeamMembershipEvent.Added)
      additions.push(tuple);
    if (exists && event.type === TeamMembershipEvent.Removed)
      removals.push(tuple);
    await client.write(additions, removals);
  }

  /** Name the holder of a grant. A team grant reaches the members of that team. */
  function granteeUser(kind: string, id: string) {
    let identityKind = kind;
    if (kind === 'member') identityKind = 'person';
    const user = objectId(identityKind, binding.silo, id);
    if (kind === 'team') return `${user}#member`;
    return user;
  }

  /** Find a newer grant that an old revocation without a recipient kind must not remove. */
  async function laterGrantForKind(event: EventEnvelope, kind: string) {
    if (!store || event.type !== 'grant.revoked') {
      return false;
    }
    const revoked = grantRevokedDataSchema.parse(event.data);
    if (revoked.granteeKind !== undefined) {
      return false;
    }
    // Check each identity separately because old removals covered every matching id.
    const data = { ...revoked, granteeKind: kind };
    const specific = { ...event, data };
    return supersededEvent(store, specific, applied);
  }

  /** Check each affected identity before an older removal can undo a later grant. */
  async function applyGrant(event: EventEnvelope, receipt: Tuple) {
    const resourceType = field(event, 'resourceType'), resourceId = field(event, 'resourceId');
    if (event.subject !== grantStream(resourceType, resourceId)) throw new Error('Grant subject mismatch');
    const target = objectId('resource', binding.silo, resourceType, resourceId);
    const grantee = field(event, 'granteeId');
    const kind = event.type === 'grant.given' ? field(event, 'granteeKind')
      : grantRevokedDataSchema.parse(event.data).granteeKind;
    let identityKinds = ['member', 'assistant', 'team'];
    if (kind) identityKinds = [kind];
    const users = new Set<string>();
    for (const identityKind of identityKinds) {
      if (await laterGrantForKind(event, identityKind)) {
        const fields = { eventId: event.id, granteeKind: identityKind, stream: event.subject };
        logger.info(fields, 'Kept a later grant while applying an old removal');
        continue;
      }
      users.add(granteeUser(identityKind, grantee));
    }
    /** Select the relationships held by the recipients of this grant. */
    function matchesGrantee(tuple: Tuple) {
      return users.has(tuple.user);
    }
    // Keep an assistant grant separate from its owner's group grant, even if ids match.
    const current = await client.read({ object: target, relation: 'use' });
    const existing = current.filter(matchesGrantee);
    const desired: Tuple[] = [];
    if (event.type === 'grant.given' && kind) {
      const user = granteeUser(kind, grantee);
      desired.push({ object: target, relation: 'use', user });
    }
    await client.write([receipt, ...desired.filter(t => !existing.some(e => same(t, e)))], existing.filter(t => !desired.some(d => same(t, d))));
    return;
  }

  /** Let the assistant act for its recorded owner or the members of its team. */
  async function applyAssistant(event: EventEnvelope, receipt: Tuple) {
    const assistantId = field(event, 'assistantId');
    const ownerId = field(event, 'ownerId');
    if (event.subject !== `assistant-${assistantId}`) throw new Error('Assistant subject mismatch');
    await client.write([{ user: field(event, 'kind') === 'team' ? `${objectId('team', binding.silo, ownerId)}#member` : objectId('person', binding.silo, ownerId), relation: 'acts_for',
      object: objectId('assistant', binding.silo, assistantId) }, receipt], []);
  }


  /** Check existing owners and membership before applying a change of ownership. */
  async function applyOwnership(event: EventEnvelope, receipt: Tuple) {
    if (event.subject !== `ownership-${binding.silo}`) {
      throw new Error('Ownership subject mismatch');
    }
    if (event.type === 'ownership.seeded') {
      const seed = ownershipSeededSchema.parse(event.data);
      for (const memberId of seed.ownerIds) {
        const user = objectId('person', binding.silo, memberId);
        const tuple = { user, object, relation: 'owner_role' };
        const projectedOwner = await client.read(tuple);
        if (!projectedOwner.length) {
          throw new Error('Seed owner is not projected');
        }
      }
      await client.write([receipt], []);
      return;
    }
    if (event.type === 'ownership.transferred'
      && ownershipTransferredSchema.parse(event.data).awaitingConfirmation) {
      await client.write([receipt], []);
      return;
    }
    const memberId = field(event, 'memberId');
    const user = objectId('person', binding.silo, memberId);
    const current = await client.read({ user, object });
    /** Find the relationship that shows an active member. */
    function hasMembership(tuple: Tuple) {
      return tuple.relation === 'member';
    }
    if (!current.some(hasMembership)) {
      throw new Error('Ownership requires active membership');
    }
    const owner = { user, object, relation: 'owner_role' };
    const admin = { user, object, relation: 'admin_role' };
    if (event.type === 'ownership.transferred') {
      const transfer = ownershipTransferredSchema.parse(event.data);
      const actor = objectId('person', binding.silo, transfer.transferredBy);
      const actorTuple = { user: actor, object, relation: 'owner_role' };
      const actorOwners = await client.read(actorTuple);
      let authorised = actorOwners.length > 0;
      if (store) {
        authorised = await ownerAtTransfer(store, event);
      }
      if (!authorised) {
        throw new Error('Transfer requires an owner');
      }
      const existingOwners = await client.read(owner);
      const exists = existingOwners.length > 0;
      await client.write(exists ? [receipt] : [owner, receipt], []);
      return;
    }
    ownershipSteppedDownSchema.parse(event.data);
    const owners = await client.read({ object, relation: 'owner_role' });
    const currentOwner = await client.read(owner);
    if (owners.length < 2 || !currentOwner.length) {
      throw new Error('At least one owner must remain');
    }
    const existingAdmins = await client.read(admin);
    const hasAdmin = existingAdmins.length > 0;
    await client.write(hasAdmin ? [receipt] : [admin, receipt], [owner]);
  }

  /**
   * Keep owner changes on the ownership stream. Return true when an older role change must be
   * recorded without taking effect. Throw when a member event tries to change an owner.
   */
  async function refuseMemberOwnerEdit(event: EventEnvelope, current: Tuple[]) {
    const seeded = await client.read({ user: object, relation: 'applied',
      object: objectId('projection_event', binding.silo, `ownership-seed-${binding.silo}`) });
    /** Find the relationship that shows an owner. */
    function isOwner(tuple: Tuple) {
      return tuple.relation === 'owner_role';
    }
    const nextRole = legacyMemberRole(event);
    if (seeded.length && (current.some(isOwner) || nextRole === 'owner')) {
      if (store && await memberEventBeforeOwnershipSeed(store, event)) {
        return false;
      }
      if (current.some(isOwner) && event.type === 'member.role_changed'
        && (nextRole === 'member' || nextRole === 'admin')) {
        return true;
      }
      throw new Error('Owner changes require the ownership stream');
    }
    return false;
  }

  /** Link the provider to its silo only when the saved provider id matches the stream. */
  async function applyProvider(event: EventEnvelope, receipt: Tuple) {
    const providerId = field(event, 'providerId');
    if (event.subject !== `provider-${providerId}`) throw new Error('Provider subject mismatch');
    const target = objectId('provider', binding.silo, providerId);
    const siloTuple = { user: object, object: target, relation: 'silo' };
    await client.write([siloTuple, receipt], []);
  }

  /**
   * Apply one saved event and its receipt once. Throw when it cannot be applied yet, so that the
   * job is tried again.
   */
  async function apply(input: EventEnvelope): Promise<void> {
    const parsed = parseEventByType(input);
    if (!parsed.success || parsed.event.silo !== binding.silo) {
      throw new Error("Invalid authorisation event or silo");
    }
    const event = parsed.event;
    const supported: readonly string[] = handlerSubscriptions['update-openfga'];
    if (!supported.includes(event.type)) {
      throw new Error(`OpenFGA event not implemented: ${event.type}`);
    }
    const receipt = {
      user: object,
      relation: "applied",
      object: objectId("projection_event", binding.silo, event.id),
    };
    if ((await client.read(receipt)).length) return;
    if (store && await supersededEvent(store, event, applied)) {
      await client.write([receipt], []);
      const fields = { eventId: event.id, eventType: event.type, stream: event.subject };
      logger.info(fields, 'Skipped an old event because a later permission change was already applied');
      return;
    }
    const roleTypes = ['member.role_changed', 'ownership.transferred', 'member.ownership_confirmed'];
    if (store && roleTypes.includes(event.type)) {
      await requireEarlierRoleChanges(store, event, applied);
    }
    if (event.type.startsWith('routine.')) {
      return applyRoutine(client, event, receipt, store);
    }
    if (event.type.startsWith('ownership.')) {
      return applyOwnership(event, receipt);
    }
    const creationHandlers: Record<string, typeof applyProvider> = {
      'provider.created': applyProvider,
      'assistant.created': applyAssistant,
    };
    const creationHandler = creationHandlers[event.type];
    if (creationHandler) return creationHandler(event, receipt);
    if (event.type.startsWith('team.')) return applyTeam(event, receipt);
    if (event.type.startsWith('grant.')) return applyGrant(event, receipt);
    if (['conversation.created', 'participant.added', 'participant.removed'].includes(event.type)) {
      await applyConversation(event, receipt);
      return;
    }
    await applyMember(event, receipt);
  }

  /** Keep role changes and the receipt together so a retry cannot restore old access. */
  async function applyMember(event: EventEnvelope, receipt: Tuple): Promise<void> {
    const memberId = field(event, "memberId");
    if (event.subject !== `member-${memberId}`) {
      throw new Error("Member subject mismatch");
    }
    const user = objectId("person", binding.silo, memberId);
    const current = await client.read({ user, object });
    const confirmation = event.type === 'member.ownership_confirmed';
    const noEffect = !confirmation && await refuseMemberOwnerEdit(event, current);
    if (noEffect) {
      await client.write([receipt], []);
      return;
    }
    /** Find the relationship that shows an active member. */
    function isMember(tuple: Tuple): boolean {
      return tuple.relation === 'member';
    }
    if ((event.type === "member.role_changed" || confirmation) && !current.some(isMember)) {
      throw new Error("Role change requires an existing member");
    }
    let desired: Tuple[] = [];
    if (event.type !== 'member.removed') {
      desired = roleTuples(user, object, legacyMemberRole(event) ?? '');
    }
    /** Select a relationship that still has to be added. */
    function missingTuple(tuple: Tuple): boolean {
      /** Recognise a relationship that OpenFGA already has. */
      function matchesCurrent(existing: Tuple): boolean {
        return same(tuple, existing);
      }
      return !current.some(matchesCurrent);
    }
    /** Select a relationship that the new role no longer includes. */
    function unwantedTuple(tuple: Tuple): boolean {
      /** Recognise a relationship that the new role keeps. */
      function matchesDesired(existing: Tuple): boolean {
        return same(tuple, existing);
      }
      return !desired.some(matchesDesired);
    }
    const missing = desired.filter(missingTuple);
    const unwanted = current.filter(unwantedTuple);
    const writes = [...missing, receipt];
    // The receipt and changes commit together, so a lost reply is safe to retry.
    // An old event after removal cannot restore the removed permissions.
    await client.write(writes, unwanted);
  }

  /** Check an event receipt while keeping an outage separate from a missing receipt. */
  function checkApplied(eventId: string) {
    const receipt = { user: object, relation: 'applied',
      object: objectId('projection_event', binding.silo, eventId) };
    return client.check(receipt);
  }

  return {
    binding,
    /** Load a Routine and the member's saved role before a short write check. */
    loadRoutineAccess(memberId: string, routineId: string) {
      return loadRoutineAccess(binding, client, store, memberId, routineId);
    },
    /** Check whether a member may see or manage a Routine. */
    routine(memberId: string, routineId: string, relation: 'read_metadata' | 'manage') {
      return checkRoutine(binding, client, store, memberId, routineId, relation);
    },
    checkApplied,
    /** Answer yes only when the receipt is confirmed. */
    async applied(eventId: string) {
      // Keep boolean callers' existing handling of missing or unavailable receipts.
      const result = await checkApplied(eventId);
      return result.allowed;
    },
    /** Check whether a member may read or manage an AI provider. */
    provider(memberId: string, providerId: string, relation: 'read' | 'manage') {
      return client.check({ user: objectId('person', binding.silo, memberId), relation,
        object: objectId('provider', binding.silo, providerId) });
    },
    /** Look up one resource grant for the exact person or assistant. */
    use(kind: ResourceSubjectKind, id: string, resourceType: string, resourceId: string)
    {
      return client.check({ user: objectId(kind, binding.silo, id), relation: 'use', object: objectId('resource', binding.silo, resourceType, resourceId) });
    },
    handler: registerHandler("update-openfga", apply),
    /** Check a member's role in this silo. */
    check(memberId: string, relation: "member" | "admin" | "owner") {
      return client.check({
        user: objectId("person", binding.silo, memberId),
        object,
        relation,
      });
    },
    /** Check whether a member may read, post in or manage a conversation. */
    conversation(memberId: string, conversationId: string,
      relation: 'read' | 'post' | 'manage_participants') {
      return client.check({ user: objectId('person', binding.silo, memberId),
        object: objectId('conversation', binding.silo, conversationId), relation });
    },
    /** Check whether a member belongs to a team. */
    team(memberId: string, teamId: string) {
      return client.check({ user: objectId('person', binding.silo, memberId), object: objectId('team', binding.silo, teamId), relation: 'member' });
    },
    /**
     * Require access to the conversation and its shared desktop, with every named event already
     * applied.
     */
    controlDesktop(memberId: string, conversationId: string, computerId: string, receipts: string[]) {
      const user = objectId('person', binding.silo, memberId);
      /** Turn an event id into the receipt that OpenFGA must hold. */
      function receiptTuple(eventId: string) {
        return { user: object, relation: 'applied',
          object: objectId('projection_event', binding.silo, eventId) };
      }
      const receiptTuples = receipts.map(receiptTuple);
      const checks = [
        { user, object: objectId('conversation', binding.silo, conversationId), relation: 'read' },
        { user, object: objectId('resource', binding.silo, 'shared_desktop', computerId), relation: 'use' },
        ...receiptTuples,
      ];
      return client.checkAll(checks);
    },
    /** Check whether an assistant may act for this member. */
    actsFor(memberId: string, assistantId: string) {
      return client.check({ user: objectId('person', binding.silo, memberId),
        object: objectId('assistant', binding.silo, assistantId), relation: 'acts_for' });
    },
  };
}
