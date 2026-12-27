import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import { MemberRefusal } from '@opencrane/people/member-refusal';
import { chatAccess, isChatRefused } from './access.ts';
import { ParticipationApplying as ChatAccessApplying } from './participation.ts';
import type { GroupOptions } from '@opencrane/people-groups/options';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

/** Look up a signed-in member before checking their access to a conversation. */
export interface MemberOptions extends ParticipationOptions {
  feed: GroupOptions['feed'];
}

export interface MemberChecks {
  write: boolean;
  conversationId?: string | undefined;
  allowApplying?: boolean;
}

/** Check the member and any requested conversation using an already verified session. */
export async function requireMemberSession<Options extends MemberOptions>(
  session: SessionData | undefined, config: AuthConfig, options: Options | undefined,
  checks: MemberChecks, originAllowed = false,
) {
  const candidate = await memberCandidate(session, config, options, checks.write, originAllowed);
  try {
    const relation = checks.write ? 'post' : 'read';
    const accessRequest = { memberId: candidate.memberId, conversationId: checks.conversationId,
      relation, allowApplying: checks.allowApplying ?? false } as const;
    const access = await chatAccess(candidate.options, accessRequest);
    return { ...candidate, access };
  } catch (error) {
    throwMemberRefusal(error);
  }
}

/** Find the member ID for a trusted session without granting access to a reply. */
export async function memberCandidate<Options extends MemberOptions>(
  session: SessionData | undefined, config: AuthConfig, options: Options | undefined,
  write = false, originAllowed = false,
) {
  if (!session) throw new MemberRefusal(401, 'refused');
  if (!options || !options.silo || !config.expectedOrgId) {
    throw new MemberRefusal(503, 'unavailable');
  }
  // Use the issuer-bound cookie and the same exact identity exceptions as sign-in.
  if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) {
    throw new MemberRefusal(403, 'refused');
  }
  if (write && !originAllowed) {
    throw new MemberRefusal(403, 'refused');
  }
  try {
    const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
    if (!memberId) throw new MemberRefusal(403, 'refused');
    return { session, memberId, options };
  } catch (error) {
    throwMemberRefusal(error);
  }
}

/** Keep a pending access update distinct from a refusal or unavailable permission check. */
function throwMemberRefusal(error: unknown): never {
  if (error instanceof MemberRefusal) throw error;
  const cause = { cause: error };
  if (error instanceof ChatAccessApplying) {
    throw new MemberRefusal(425, 'access_applying', cause);
  }
  if (isChatRefused(error)) throw new MemberRefusal(403, 'refused', cause);
  throw new MemberRefusal(503, 'unavailable', cause);
}
