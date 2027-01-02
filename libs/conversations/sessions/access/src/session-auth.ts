/** @file Check that a live connection still belongs to a signed-in member of this organisation. */
import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import type { SessionData } from '@opencrane/auth-sessions';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';

/** Require a current session for this organisation and silo. */
export function validChatSession(session: SessionData, config: AuthConfig, options: ChatOptions) {
  return isOrganisationSession(config, session) && session.exp * 1000 > Date.now() &&
    options.silo === options.binding.silo;
}
