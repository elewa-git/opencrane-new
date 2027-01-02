/** @file Set the independent account examples for signed-in identity and assistant tests. */

/** Identify the test streams and the expected responses to account requests. */
export const AccountExample = {
  /** Bind saved events and session checks to one installation. */
  Silo: 'test',
  /** Read only the account that owns the supplied session. */
  AccountPath: '/api/account',
  /** Save the choices at the start of the welcome. */
  WelcomeStarted: 'onboarding.welcome_started',
  /** Identify the initial welcome for this member. */
  WelcomeId: 'welcome-alice',
  /** Attribute an assignment to the lifecycle service. */
  System: 'system',
  /** Reject any attempt to scan every team on a normal read. */
  EveryTeam: 'team-*',
  /** Keep a different team out of the account results. */
  OtherTeam: 'team-other',
  /** Limit member history reads to the active account. */
  MemberStream: 'member-alice',
  /** Read only the relevant ownership history. */
  Owners: 'ownership-test',
  /** Admit a member without a personal assistant request. */
  None: 'none',
  /** Ask the service to create a personal assistant. */
  Provision: 'provision',
  /** Report membership saved by a local administrator. */
  Local: 'local',
  /** Report membership synchronised by the identity provider. */
  Directory: 'identity_provider',
  /** Withhold account details from an unauthorised caller. */
  Refused: 'refused',
  /** Reject an attempt to supply another identity through the URL. */
  Invalid: 'invalid',
  /** Withhold details when the account facts cannot be verified. */
  Unavailable: 'unavailable',
  /** Replace an earlier persona answer. */
  Replace: 'replace',
  /** Report a saved assignment after checking its owner. */
  Assigned: 'assigned',
} as const;
