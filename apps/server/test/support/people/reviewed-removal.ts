/** @file Prepare an authorised removal so a test can revoke access during an active session. */

import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { assert, expect } from 'vitest';
import { encodeSession } from '@opencrane/auth/session';
import type { AuthConfig } from '@opencrane/auth/config';
import { memberAuthorisation } from '@opencrane/authz/members';
import { envelope } from '@opencrane/event-store/model-event';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { computers } from '@opencrane/projections/computers';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
import { routines } from '@opencrane/projections/routines';
import type { ProjectionRunner } from '@opencrane/projections/runner';
import { memberDepartureSchema } from '@opencrane/protocol-people-inventory';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { MemberRecord, MemberReply } from '../../people/wire/membership.ts';

const defaultMember = 'alice';
const actor = 'removal-admin';
const sessionExpirySeconds = 2_000_000_000;
const millisecondsPerSecond = 1_000;

/** Give the reviewer an active admin role before asking for the departure inventory. */
async function admitReviewer(config: AuthConfig, options: GroupOptions)
{
  const subject = `member-${actor}`;
  const invitationId = randomUUID();
  const invitedIdentity = { issuer: config.issuerUrl, sub: actor };
  const member = {
    memberId: actor,
    invitationId,
    email: 'admin@example.test',
    role: MemberRole.Admin,
  };
  const invitation = { ...member, invitedBy: 'owner', invitedIdentity };
  const join = { ...member, displayName: 'Removal admin' };
  const auth = memberAuthorisation(options.binding);
  const records = [[MemberRecord.Invited, invitation], [MemberRecord.Joined, join]] as const;
  for (const [type, data] of records) {
    const event = envelope(options.silo, subject, type, data);
    event.principal = { kind: PrincipalKind.Human, id: actor };
    const command = { event, expectedSequence: await options.store.head(subject) };
    const saved = await options.store.append(command);
    const appendStatus = expect(saved.status);
    appendStatus.toBe(MemberReply.Appended);
    if (type === MemberRecord.Joined)
      await auth.handler.handle(event, options.db);
  }
}

/** Reuse the reviewer's signed-in session for the review and the later removal. */
function reviewerHeaders(config: AuthConfig)
{
  const orgId = config.expectedOrgId;
  assert.isDefined(orgId);
  const session = {
    sub: actor,
    orgId,
    roles: [],
    authTime: Math.floor(Date.now() / millisecondsPerSecond),
    exp: sessionExpirySeconds,
  };
  const origin = new URL(config.redirectUri).origin;
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  return { origin, cookie, 'content-type': 'application/json' };
}

/** Review the member now and return a function that submits that exact revision later. */
export async function reviewedRemoval(
  app: FastifyInstance,
  config: AuthConfig,
  options: GroupOptions,
  runner: ProjectionRunner,
  memberId = defaultMember,
)
{
  await admitReviewer(config, options);
  await runner.initialise(routines);
  for (const projection of [members, conversations, computers, routines])
    await runner.run(projection);

  const headers = reviewerHeaders(config);
  const reviewRequest = { url: `/api/members/${memberId}/departure`, headers };
  const review = await app.inject(reviewRequest);
  const reviewStatus = expect(review.statusCode, review.body);
  reviewStatus.toBe(200);
  const departure = memberDepartureSchema.parse(review.json());
  const complete = expect(departure.complete);
  complete.toBe(true);
  const payload = {
    commandId: randomUUID(),
    expectedSequence: departure.memberSequence,
    reviewRevision: departure.reviewRevision,
  };

  /** Send the saved review to the running server when the caller is ready to revoke access. */
  async function remove()
  {
    const address = app.server.address();
    if (!address || typeof address === 'string')
      throw new Error('No HTTP port');
    const request = { method: 'POST', headers, body: JSON.stringify(payload) };
    const url = `http://127.0.0.1:${address.port}/api/members/${memberId}/remove`;
    const response = await fetch(url, request);
    const removeStatus = expect(response.status, await response.text());
    removeStatus.toBe(200);
  }

  return remove;
}
