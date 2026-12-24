import { isOrganisationSession, type AuthConfig, type SessionData } from '@opencrane/auth';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';

/** Require a current session for this organisation and silo. */
export function validChatSession(session: SessionData, config: AuthConfig, options: ChatOptions) {
  return isOrganisationSession(config, session) && session.exp * 1000 > Date.now() &&
    options.silo === options.binding.silo;
}
