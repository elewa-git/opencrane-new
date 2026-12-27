/** @file Serve the access and departure reviews administrators read before a removal. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberRole } from '@opencrane/events-people-membership';
import { currentMembership } from '@opencrane/people-ownership/state';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { memberInventory, reviewedRevision } from '@opencrane/people-inventory';
import { memberAccessSchema, memberDepartureSchema } from '@opencrane/protocol-people-inventory';
import { ToolSection } from '@opencrane/protocol-people-inventory/review';
import { MemberChangeResult } from '@opencrane/protocol-people-members';
import { extendToolAvailability } from '@opencrane/tools-catalogue-explanation/member-availability';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

import { memberRefused, memberUnavailable } from '../shared/member-http.ts';

const parameters = z.strictObject({ memberId: recordIdSchema });
const reviewTimeoutMs = 10_000;
const reviewUnavailable = 'Inventory unavailable';

/** Identify which part of a review the server could not verify. */
const UnavailableSection = {
  /** A membership or ownership change invalidated the departure review. */
  ChangedMembership: 'changed_membership',
} as const;

/** Register both administrative views of a member’s current access. */
export function registerMemberInventory(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  app.get('/api/members/:memberId/access', handler);
  app.get('/api/members/:memberId/departure', handler);
  /** Recheck the caller before exposing a completed review or reporting a missing member. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return memberRefused(reply, 401);
    if (!options)
      return memberUnavailable(reply);
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
      return memberRefused(reply, 403);
    }
    const parsed = parameters.safeParse(request.params);
    if (!parsed.success)
      return memberRefused(reply, 400);
    try {
      const caller = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!caller)
        throw new MemberAccessRefused('Active membership required');
      const memberId = parsed.data.memberId;
      const loading = prepareInventory(options, memberId);
      const [prepared] = await Promise.allSettled([loading]);
      await readActiveMember(options.store, options.binding, caller, MemberRole.Admin);
      if ('reason' in prepared) {
        const cause = prepared.reason instanceof Error ? prepared.reason : undefined;
        throw new Error(reviewUnavailable, { cause });
      }
      if (!prepared.value.target.role) {
        reply.code(404);
        const response = { status: MemberChangeResult.NotFound };
        return reply.send(response);
      }
      if (reply.sent)
        return reply;
      return await sendInventory(reply, request, options, memberId, prepared.value);
    } catch (error) {
      if (reply.sent)
        return reply;
      if (error instanceof MemberAccessRefused)
        return memberRefused(reply, 403);
      return memberUnavailable(reply);
    }
  }
}

/** Limit preparation time and clear the timer when the review finishes. */
async function prepareInventory(options: GroupOptions, memberId: string)
{
  const expired = Promise.withResolvers<never>();
  /** Reject a review that cannot finish within the request deadline. */
  function expire()
  {
    expired.reject(new Error(reviewUnavailable));
  }
  const watchdog = setTimeout(expire, reviewTimeoutMs);
  try {
    const loading = loadInventory(options, memberId);
    return await Promise.race([loading, expired.promise]);
  } finally {
    clearTimeout(watchdog);
  }
}

/** Read the member’s current role, saved position and access with a common deadline. */
async function loadInventory(options: GroupOptions, memberId: string)
{
  const deadline = performance.now() + reviewTimeoutMs;
  const memberSequence = await options.store.head(`member-${memberId}`, deadline);
  const target = await currentMembership(options.store, options.silo, memberId, undefined, deadline);
  const inventory = await memberInventory(options, memberId, deadline);
  return { target, inventory, memberSequence };
}

/** Check tool availability for access or recheck membership before offering removal. */
async function sendInventory(reply: FastifyReply, request: FastifyRequest, options: GroupOptions,
  memberId: string, review: Awaited<ReturnType<typeof loadInventory>>)
{
  const { target, inventory, memberSequence } = review;
  const checkedAt = new Date().toISOString();
  const { rows, assistantIds: _assistantIds, checkCurrent: _checkCurrent,
    grantInputsComplete: _grantInputsComplete, ...departure } = inventory;
  if (request.routeOptions.url?.endsWith('/access')) {
    await extendToolAvailability(options, memberId, inventory, performance.now() + reviewTimeoutMs);
    if (reply.sent)
      return reply;
    const unavailableSections = [...inventory.unavailableSections];
    if (rows.length)
      unavailableSections.push(ToolSection.Availability);
    const body = { checkedAt, complete: unavailableSections.length === 0, unavailableSections,
      rows };
    return reply.send(memberAccessSchema.parse(body));
  }
  const ownershipSequence = target.ownership.at(-1)?.sequence ?? 0;
  const memberNow = await options.store.head(`member-${memberId}`);
  const ownershipNow = await options.store.head(`ownership-${options.silo}`);
  if (memberNow !== memberSequence || ownershipNow !== ownershipSequence) {
    departure.complete = false;
    departure.unavailableSections.push(UnavailableSection.ChangedMembership);
  }
  departure.reviewRevision = reviewedRevision(departure.reviewRevision, memberSequence,
    ownershipSequence);
  const body = { ...departure, accessLost: rows, checkedAt, memberSequence,
    ownershipSequence, permissions: { remove: departure.complete &&
      target.role !== MemberRole.Owner } };
  return reply.send(memberDepartureSchema.parse(body));
}
