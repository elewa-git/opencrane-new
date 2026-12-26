/** @file Describe the reasons Server may give when a member cannot connect a tool. */
import { IntegrationStatus } from '../integration-status.ts';

/** Explain why Server cannot change or display a personal tool connection. */
export const PersonalConnectionReason = {
  /** Ask the member to sign in again. */
  NoSession: 'no_session',
  /** Refuse a session from another organisation. */
  WrongOrganisation: 'wrong_organisation',
  /** Refuse a write submitted from another site. */
  WrongOrigin: 'wrong_origin',
  /** Stop if the authorisation service belongs to another silo. */
  WrongSilo: 'wrong_silo',
  /** Require an active member with access to this tool server. */
  AccessRequired: 'access_required',
  /** Reject a malformed command without describing its contents. */
  InvalidInput: 'invalid_input',
  /** Keep the current key when the account check fails. */
  IdentityUnverified: 'identity_unverified',
  /** Tell the caller that the operation could not finish. */
  Unavailable: IntegrationStatus.Unavailable,
} as const;

/** Derive the accepted refusal reasons from the values sent to the browser. */
export type PersonalConnectionReason =
  typeof PersonalConnectionReason[keyof typeof PersonalConnectionReason];
