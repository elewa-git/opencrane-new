/** @file Name the reason shown when the account owner has not allowed this assistant. */
import { PersonalConnectionReason } from '@opencrane/protocol-tools-personal';

/**
 * Say that the member has an account but has not let this assistant use it.
 * The member can fix this by giving consent. A new sign-in is not needed.
 */
export const consentRequired = PersonalConnectionReason.assistant_not_allowed;
