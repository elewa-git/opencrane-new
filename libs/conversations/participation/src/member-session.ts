/**
 * @file Turn a signed-in browser session into a member with checked conversation access.
 *
 * The server's sign-in and member guards call this, and each refusal carries the HTTP status to
 * return.
 */
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { MemberAccessStatus, MemberRefusal } from '@opencrane/people/member-refusal';
import type { GroupOptions, ParticipationOptions } from '@opencrane/people-groups/options';

import { chatAccess } from './access.ts';
import { isChatRefused } from './chat-refusals.logic.ts';
import { ConversationRelation } from './models/access-request.model.ts';
import { ParticipationApplying as ChatAccessApplying } from './participation-refusals.logic.ts';

/** Look up a signed-in member before checking their access to a conversation. */
export interface MemberOptions extends ParticipationOptions {
  /** Look up the member who matches the signed-in identity. */
  feed: GroupOptions['feed'];
}

/** Say what the request needs beyond a valid session. */
export interface MemberChecks {
  /** Require a trusted browser origin and permission to post. */
  write: boolean;
  /** Check access to this conversation as well as membership. */
  conversationId?: string | undefined;
  /** Accept a recorded join before the permission service has applied it. */
  allowApplying?: boolean;
}

/** Check the member and any requested conversation using an already verified session. */
export async function requireMemberSession<Options extends MemberOptions>(
  session: SessionData | undefined, config: AuthConfig, options: Options | undefined,
  checks: MemberChecks, originAllowed = false,
)
{
  const candidate = await memberCandidate(session, config, options, checks.write, originAllowed);
  try {
    const relation = checks.write ? ConversationRelation.Post : ConversationRelation.Read;
    const accessRequest = { memberId: candidate.memberId, conversationId: checks.conversationId,
      relation, allowApplying: checks.allowApplying ?? false } as const;
    const access = await chatAccess(candidate.options, accessRequest);
    return { ...candidate, access };
  } catch (cause) {
    if (cause instanceof Error)
      throwMemberRefusal(cause);
    const error = new Error('Conversation access check failed', { cause });
    throwMemberRefusal(error);
  }
}

/** Find the member ID for a trusted session without granting access to a reply. */
export async function memberCandidate<Options extends MemberOptions>(
  session: SessionData | undefined, config: AuthConfig, options: Options | undefined,
  write = false, originAllowed = false,
)
{
  if (!session)
    throw new MemberRefusal(401, MemberAccessStatus.Refused);
  if (!options || !options.silo || !config.expectedOrgId) {
    throw new MemberRefusal(503, MemberAccessStatus.Unavailable);
  }
  // Use the issuer-bound cookie and the same exact identity exceptions as sign-in.
  if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
    throw new MemberRefusal(403, MemberAccessStatus.Refused);
  }
  if (write && !originAllowed) {
    throw new MemberRefusal(403, MemberAccessStatus.Refused);
  }
  try {
    const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
    if (!memberId)
      throw new MemberRefusal(403, MemberAccessStatus.Refused);
    return { session, memberId, options };
  } catch (cause) {
    if (cause instanceof Error)
      throwMemberRefusal(cause);
    const error = new Error('Session member lookup failed', { cause });
    throwMemberRefusal(error);
  }
}

/** Keep a pending access update distinct from a refusal or unavailable permission check. */
function throwMemberRefusal(error: Error): never
{
  if (error instanceof MemberRefusal)
    throw error;
  const cause = { cause: error };
  if (error instanceof ChatAccessApplying) {
    throw new MemberRefusal(425, MemberAccessStatus.Applying, cause);
  }
  if (isChatRefused(error))
    throw new MemberRefusal(403, MemberAccessStatus.Refused, cause);
  throw new MemberRefusal(503, MemberAccessStatus.Unavailable, cause);
}
