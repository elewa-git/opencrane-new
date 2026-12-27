/** @file Read the member directory and limit each detail reply to the caller’s access. */

import type { FastifyBaseLogger, FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { memberAuthorisation } from '@opencrane/authz/members';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberRole, memberJoinedDataSchema } from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { currentMembership } from '@opencrane/people-ownership/state';
import { readActiveIdentity } from '@opencrane/people-invitations/admission';
import type { MemberAccount } from '@opencrane/people-invitations/account-membership';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { memberCounts } from '@opencrane/people-inventory/counts';
import {
  MemberChangeResult, MemberProgress, memberAccessApplyingSchema, memberDetailSchema,
  memberDirectoryRowSchema, memberDirectorySchema, memberGroupLimit, memberHeaderSchema,
  memberPageQuerySchema,
} from '@opencrane/protocol-people-members';
import type { GroupOptions } from '@opencrane/tools-accounts/options';

import { registerToolExplanation } from '../../integrations/access/explanation-routes.ts';
import { memberRefused, memberUnavailable } from '../shared/member-http.ts';
import { registerMemberInventory } from './inventory-routes.ts';
import { DirectoryError, MemberReadFailure, memberReadFailure } from './read-failure.ts';

const memberReadTimeoutMs = 10_000;
const maximumCauseDepth = 4;
const readUnavailable = 'Member read unavailable';
const activeIdentity = 'active' satisfies Awaited<ReturnType<typeof readActiveIdentity>>['status'];

/** Identify the stage still pending if the directory cannot finish a read. */
const DirectoryStage = {
  /** Check the requested page or member ID. */
  Request: 'request',
  /** Confirm the caller's active membership and current permission. */
  Access: 'caller_access',
  /** Load the page and the totals requested by an administrator. */
  Directory: 'member_directory',
  /** Read one member's header or full details. */
  Details: 'member_detail',
} as const;

const parameters = z.object({ memberId: recordIdSchema.optional() });

class InvalidMemberRequest extends Error
{
  /** Preserve the input validation error separately from a damaged saved record. */
  constructor(error: z.ZodError)
  {
    super('Invalid member request', { cause: error });
  }
}

class MemberAdmissionApplying extends Error
{
}
class MemberPermissionsUnavailable extends Error
{
  /** Retain the permission service failure for a safe diagnostic. */
  constructor(cause: Error)
  {
    super(DirectoryError.Permissions, { cause });
  }
}

const admissionWaitMs = 30_000;
const permissionErrorCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN',
]);

type Membership = Awaited<ReturnType<typeof currentMembership>>;

/** Register member listings and the related access and tool checks. */
export function registerMemberReads(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions)
{
  registerMemberInventory(app, config, options);
  registerToolExplanation(app, config, options);
  app.get('/api/members', handler);
  app.get('/api/members/:memberId', handler);
  /** Verify access before returning a page, header or detailed member record. */
  async function handler(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return memberRefused(reply, 401);
    if (!options) {
      const diagnostic = { reason: MemberReadFailure.DependenciesMissing };
      request.log.error(diagnostic, readUnavailable);
      return memberUnavailable(reply);
    }
    if (!trustedRead(config, options, session)) {
      return memberRefused(reply, 403);
    }
    let stage: typeof DirectoryStage[keyof typeof DirectoryStage] = DirectoryStage.Request;
    /** End the request and log which read is still waiting. */
    function expire()
    {
      if (reply.sent)
        return;
      const diagnostic = { stage, reason: MemberReadFailure.DeadlineExceeded };
      request.log.error(diagnostic, readUnavailable);
      void memberUnavailable(reply);
    }
    const watchdog = setTimeout(expire, memberReadTimeoutMs);
    try {
      const { memberId } = requestData(parameters.safeParse(request.params));
      let query: z.infer<typeof memberPageQuerySchema> | undefined;
      if (!memberId)
        query = requestData(memberPageQuerySchema.safeParse(request.query));
      stage = DirectoryStage.Access;
      const account = { issuer: config.issuerUrl, sub: session.sub };
      const caller = await authoriseRead(options, account, memberId);
      if (!memberId) {
        stage = DirectoryStage.Directory;
        const directory = await readDirectory(options, query, request.log);
        if (reply.sent)
          return reply;
        return reply.send(memberDirectorySchema.parse(directory));
      }
      stage = DirectoryStage.Details;
      const response = await readHeader(options, memberId, caller.management, caller.role);
      if (reply.sent)
        return reply;
      reply.code(response.code);
      return reply.send(response.body);
    } catch (error) {
      if (reply.sent)
        return reply;
      if (error instanceof InvalidMemberRequest)
        return memberRefused(reply, 400);
      if (error instanceof MemberAccessRefused)
        return memberRefused(reply, 403);
      if (error instanceof MemberAdmissionApplying) {
        const response = { status: memberAccessApplyingSchema.shape.status.value };
        reply.code(425);
        return reply.send(response);
      }
      const failure = error instanceof Error ? error : undefined;
      const reason = memberReadFailure(failure);
      const diagnostic = { stage, reason, ...permissionDiagnostic(failure) };
      request.log.error(diagnostic, readUnavailable);
      return memberUnavailable(reply);
    } finally {
      clearTimeout(watchdog);
    }
  }
}

/** Check saved membership and applied permissions before disclosing member data. */
async function authoriseRead(options: GroupOptions, account: MemberAccount,
  targetId: string | undefined)
{
  const { store, db, silo, binding } = options;
  const now = new Date();
  const identity = await readActiveIdentity(store, db, silo, account, now);
  if (identity.status !== activeIdentity) {
    throw new MemberAccessRefused('Active membership required');
  }

  const caller = identity.memberId;
  const membership = await currentMembership(store, silo, caller);
  const management = isManager(membership.role);
  if (!targetId && !management) {
    throw new MemberAccessRefused('Owner or Admin required');
  }
  const admission = recentAdmission(membership, caller, now);
  if (!identity.projectedJoined) {
    // Trust a recent saved admission to ask for a wait while the member table is behind it.
    if (admission && admission.sequence > identity.projectedSequence) {
      throw new MemberAdmissionApplying();
    }
    throw new MemberAccessRefused('Active membership required');
  }

  const requiredRole = management ? MemberRole.Admin : MemberRole.Member;
  const applied = await requireAdmissionApplied(options, admission);
  const role = await readActiveMember(store, binding, caller, requiredRole, applied);
  return { role, management };
}

/** Find a recent invitation acceptance or first owner claim that may still be applying. */
function recentAdmission(membership: Membership, caller: string, now: Date)
{
  const subject = `member-${caller}`;
  /** Consider only changes to the member who is making the request. */
  function concernsCaller(row: Membership['facts'][number])
  {
    return row.event.subject === subject;
  }
  const latest = membership.facts.findLast(concernsCaller);
  if (!latest) {
    return undefined;
  }
  const age = now.getTime() - Date.parse(latest.event.time);
  if (age < 0 || age >= admissionWaitMs) {
    return undefined;
  }
  if (latest.event.type === MemberEvent.OwnerBootstrapped) {
    return latest;
  }
  // Treat only accepted invitations as new access. Older joins may lack an invitation.
  if (latest.event.type === MemberEvent.Joined) {
    const join = memberJoinedDataSchema.parse(latest.event.data);
    if (join.invitationId) {
      return latest;
    }
  }
  return undefined;
}

/** Confirm a recent admission and return its receipt check. */
async function requireAdmissionApplied(options: GroupOptions,
  admission: ReturnType<typeof recentAdmission>)
{
  if (!admission) {
    return undefined;
  }
  const auth = memberAuthorisation(options.binding);
  const admissionId = admission.event.id;
  await requireReceipt(auth, admissionId);
  const firstOwnerClaim = admission.event.type === MemberEvent.OwnerBootstrapped;

  /** Reuse the checked admission receipt and verify any separate ownership change. */
  async function applied(eventId: string, eventType: string)
  {
    // Reuse only this receipt. Ownership and other changes have their own receipts.
    if (eventId === admissionId) {
      return true;
    }
    // Check the ownership seed seen by the final read. The worker may have just saved it.
    if (firstOwnerClaim && eventType === OwnershipEventType.Seeded) {
      return requireReceipt(auth, eventId);
    }
    return auth.applied(eventId);
  }
  return applied;
}

/** Distinguish a pending permission update from an unavailable permission service. */
async function requireReceipt(auth: ReturnType<typeof memberAuthorisation>, eventId: string)
{
  const receipt = await auth.checkApplied(eventId);
  if (receipt.status === MemberProgress.Unavailable) {
    throw new MemberPermissionsUnavailable(receipt.error);
  }
  if (!receipt.allowed) {
    throw new MemberAdmissionApplying();
  }
  return true;
}

/** Report only recognised network codes or HTTP statuses from a permission error. */
function permissionDiagnostic(error: Error | undefined)
{
  if (!(error instanceof MemberPermissionsUnavailable)) {
    return {};
  }
  // Log only recognised network codes or HTTP statuses. The cause may contain private URLs.
  let cause = error.cause instanceof Error ? error.cause : undefined;
  for (let depth = 0; depth < maximumCauseDepth && cause; depth += 1) {
    if ('code' in cause && typeof cause.code === 'string' && permissionErrorCodes.has(cause.code)) {
      return { dependencyCode: cause.code };
    }
    if ('statusCode' in cause && typeof cause.statusCode === 'number') {
      const status = cause.statusCode;
      if (Number.isInteger(status) && status >= 400 && status <= 599)
        return { dependencyStatus: status };
    }
    cause = cause.cause instanceof Error ? cause.cause : undefined;
  }
  return { dependencyCode: 'unknown' };
}

/** Mark invalid browser input separately from invalid content in the read tables. */
function requestData<Value>(result: z.ZodSafeParseResult<Value>): Value
{
  if (!result.success)
    throw new InvalidMemberRequest(result.error);
  return result.data;
}

/** Read bounded content for one authorised directory row. */
async function directoryRow(options: GroupOptions, memberId: string,
  membership: Membership)
{
  const result = await options.db.query<{ email: string; display_name: string | null }>(
    'SELECT email, display_name FROM members WHERE silo = $1 AND member_id = $2',
    [options.silo, memberId]);
  const member = result.rows[0];
  /** Use an accepted invitation or owner claim to establish when this member joined. */
  function isJoin(row: (typeof membership.facts)[number])
  {
    return row.event.type === MemberEvent.Joined || row.event.type === MemberEvent.OwnerBootstrapped;
  }
  const joins = membership.facts.filter(isJoin);
  const joinedAt = joins.at(-1)?.event.time;
  if (!member || !joinedAt)
    throw new Error(DirectoryError.MissingContent);
  const groups = await options.db.query<{
    groupId: string; name: string; membershipSource: string;
  }>(`SELECT g.group_id AS "groupId", g.name, m.membership_source AS "membershipSource"
    FROM group_members m JOIN groups g USING (silo, group_id)
    WHERE m.silo = $1 AND m.member_id = $2 ORDER BY g.group_id LIMIT $3`,
  [options.silo, memberId, memberGroupLimit + 1]);
  if (groups.rows.length > memberGroupLimit)
    throw new Error(DirectoryError.GroupLimit);
  return { memberId, displayName: member.display_name, email: member.email,
    role: membership.role, status: memberDirectoryRowSchema.shape.status.value, joinedAt,
      groups: groups.rows };
}

/** List active members in the requested page and include current membership totals. */
async function readDirectory(options: GroupOptions,
  input: z.infer<typeof memberPageQuerySchema> | undefined, logger: FastifyBaseLogger)
{
  if (!input)
    throw new Error('Directory query was not parsed');
  const result = await options.db.query<{ member_id: string }>(
    `SELECT member_id FROM members WHERE silo = $1 AND status = 'joined' AND member_id > $2
      AND ($3 = '' OR strpos(lower(coalesce(display_name, '')), lower($3)) > 0
        OR strpos(lower(email), lower($3)) > 0) ORDER BY member_id LIMIT $4`,
    [options.silo, input.after, input.q, input.limit + 1]);
  const page = result.rows.slice(0, input.limit);
  const rows: Awaited<ReturnType<typeof directoryRow>>[] = [];
  for (const row of page) {
    const membership = await currentMembership(options.store, options.silo, row.member_id);
    if (membership.role)
      rows.push(await directoryRow(options, row.member_id, membership));
  }
  let next: string | null = null;
  if (result.rows.length > input.limit)
    next = page.at(-1)?.member_id ?? null;
  const checkedAt = new Date().toISOString();
  const totals = await memberCounts(options, checkedAt, logger);
  return { rows, next, ...totals, checkedAt, permissions: { invite: true } };
}

/** Give ordinary readers a header and managers the details needed to review changes. */
async function readHeader(options: GroupOptions, memberId: string,
  management: boolean, callerRole: string)
{
  const target = await currentMembership(options.store, options.silo, memberId);
  if (!target.role)
    return { code: 404, body: { status: MemberChangeResult.NotFound } };
  const result = await options.db.query<{ display_name: string | null }>(
    'SELECT display_name FROM members WHERE silo = $1 AND member_id = $2',
    [options.silo, memberId]);
  if (!result.rows[0])
    throw new Error(DirectoryError.MissingContent);
  const permissions = { changeRole: false, remove: false, manageOwnership: false };
  const header = { memberId, displayName: result.rows[0].display_name, role: target.role,
    permissions };
  if (!management)
    return { code: 200, body: memberHeaderSchema.parse(header) };
  const record = await directoryRow(options, memberId, target);
  const memberSequence = await options.store.head(`member-${memberId}`);
  const ownershipSequence = target.ownership.at(-1)?.sequence ?? 0;
  const canManageTarget = target.role !== MemberRole.Owner;
  const detail = { ...record, permissions: { changeRole: canManageTarget,
    remove: canManageTarget, manageOwnership: callerRole === MemberRole.Owner },
    memberSequence, ownershipSequence, personalAssistant: { status: MemberProgress.Unavailable },
    rejoinedAt: { status: MemberProgress.Unavailable } };
  return { code: 200, body: memberDetailSchema.parse(detail) };
}

/** Require the configured organisation and a permission store for this silo. */
function trustedRead(config: AuthConfig, options: GroupOptions,
  session: SessionData)
{
  return isOrganisationSession(config, session) && options.silo === options.binding.silo;
}

/** Only owners and admins may read the full directory. */
function isManager(role: string)
{
  return role === MemberRole.Owner || role === MemberRole.Admin;
}
