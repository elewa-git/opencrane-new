/** @file Serve the access and departure reviews administrators read before a removal. */
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people';
import { currentMembership } from '@opencrane/people';
import { memberAccessSchema, memberDepartureSchema } from '@opencrane/protocol-people-inventory';
import type { GroupOptions } from '@opencrane/tools';
import { extendToolAvailability } from '@opencrane/tools';
import { sessionFor } from '@opencrane/auth/request-session';
import { memberInventory, reviewedRevision } from '@opencrane/people/inventory';

const parameters = z.object({ memberId: recordIdSchema }).strict();
/** Register both administrative views of a member’s current access. */
export function registerMemberInventory(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions) {
  app.get('/api/members/:memberId/access', handler);
  app.get('/api/members/:memberId/departure', handler);
  /** Recheck the caller before exposing a completed review or reporting a missing member. */
  async function handler(request: FastifyRequest, reply: FastifyReply) {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session) return reply.code(401).send({ status: 'refused' });
    if (!options) return reply.code(503).send({ status: 'unavailable' });
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
      return reply.code(403).send({ status: 'refused' });
    }
    const parsed = parameters.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ status: 'refused' });
    try {
      const caller = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!caller) throw new MemberAccessRefused('Active membership required');
      const memberId = parsed.data.memberId;
      const loading = prepareInventory(options, memberId);
      const [prepared] = await Promise.allSettled([loading]);
      await readActiveMember(options.store, options.binding, caller, 'admin');
      if (prepared.status === 'rejected') throw new Error('Inventory unavailable');
      const { target, inventory, memberSequence } = prepared.value;
      if (!target.role) return reply.code(404).send({ status: 'not_found' });
      if (reply.sent) return reply;
      return await sendInventory(reply, request, options, memberId, target, inventory, memberSequence);
    } catch (error) {
      if (reply.sent) return reply;
      let code = 503;
      if (error instanceof MemberAccessRefused) code = 403;
      return reply.code(code).send({ status: code === 503 ? 'unavailable' : 'refused' });
    }
  }
}

/** Limit preparation time and clear the timer when the review finishes. */
async function prepareInventory(options: GroupOptions, memberId: string) {
  const expired = Promise.withResolvers<never>();
  /** Reject a review that cannot finish within the request deadline. */
  function expire() { expired.reject(new Error('Inventory unavailable')); }
  const watchdog = setTimeout(expire, 10_000);
  try {
    const loading = loadInventory(options, memberId);
    return await Promise.race([loading, expired.promise]);
  } finally {
    clearTimeout(watchdog);
  }
}

/** Read the member’s current role, saved position and access with a common deadline. */
async function loadInventory(options: GroupOptions, memberId: string) {
  const deadline = performance.now() + 10_000;
  const memberSequence = await options.store.head(`member-${memberId}`, deadline);
  const target = await currentMembership(options.store, options.silo, memberId, undefined, deadline);
  const inventory = await memberInventory(options, memberId, deadline);
  return { target, inventory, memberSequence };
}

/** Check tool availability for access or recheck membership before offering removal. */
async function sendInventory(reply: FastifyReply, request: FastifyRequest, options: GroupOptions,
  memberId: string, target: Awaited<ReturnType<typeof currentMembership>>,
  inventory: Awaited<ReturnType<typeof memberInventory>>, memberSequence: number) {
  const checkedAt = new Date().toISOString();
  const { rows, assistantIds: _assistantIds, checkCurrent: _checkCurrent,
    grantInputsComplete: _grantInputsComplete, ...departure } = inventory;
  if (request.routeOptions.url?.endsWith('/access')) {
    await extendToolAvailability(options, memberId, inventory, performance.now() + 10_000);
    if (reply.sent) return reply;
    const unavailableSections = [...inventory.unavailableSections];
    if (rows.length) unavailableSections.push('use_availability');
    const body = { checkedAt, complete: unavailableSections.length === 0, unavailableSections, rows };
    return reply.send(memberAccessSchema.parse(body));
  }
  const ownershipSequence = target.ownership.at(-1)?.sequence ?? 0;
  const memberNow = await options.store.head(`member-${memberId}`);
  const ownershipNow = await options.store.head(`ownership-${options.silo}`);
  if (memberNow !== memberSequence || ownershipNow !== ownershipSequence) {
    departure.complete = false;
    departure.unavailableSections.push('changed_membership');
  }
  departure.reviewRevision = reviewedRevision(departure.reviewRevision, memberSequence,
    ownershipSequence);
  const body = { ...departure, accessLost: rows, checkedAt, memberSequence,
    ownershipSequence, permissions: { remove: departure.complete && target.role !== 'owner' } };
  return reply.send(memberDepartureSchema.parse(body));
}
