/** @file Pin the installations, access changes and replies expected by integration tests. */

/** Exercise a local catalogue and permission store using independent wire examples. */
export const IntegrationExample = {
  /** Use a single local installation for an authorised request. */
  Silo: 'acme',
  /** Bind the browser session to the installation. */
  Organisation: 'org-acme',
  /** Use the browser origin that issued the session. */
  Origin: 'https://app.example.test',
  /** Present a record from a different installation. */
  Foreign: 'foreign',
  /** Identify a different integration or owner. */
  Other: 'other',
  /** Identify the registered tool server. */
  Server: 'fixture',
  /** Read the stream that owns the saved catalogue. */
  ServerStream: 'mcp-fixture',
  /** Select the assistant rather than its owner. */
  Assistant: 'assistant',
  /** Read the assistant whose grants can change. */
  AssistantStream: 'assistant-helper',
  /** Read the target member’s current status. */
  MemberStream: 'member-bob',
  /** Observe a change in the administrator’s role. */
  AdminStream: 'member-admin',
  /** Observe the membership of the original owner. */
  OwnerStream: 'member-owner',
  /** Create a team before choosing it as a recipient. */
  TeamCreated: 'team.created',
  /** Include a member when counting the team. */
  TeamMemberAdded: 'team.member_added',
  /** Change the assistant settings while access is checked. */
  AssistantChanged: 'assistant.settings_changed',
  /** Withdraw membership before completing a write. */
  MemberRemoved: 'member.removed',
  /** Save the original tool installation. */
  Registered: 'mcp.server_registered',
  /** Publish a reviewed catalogue. */
  Published: 'mcp.server_published',
  /** Withdraw the catalogue without deleting earlier receipts. */
  Unpublished: 'mcp.server_unpublished',
  /** Use an integration hosted outside the silo. */
  Remote: 'remote',
  /** Ask to grant access to a chosen recipient. */
  Grant: 'grant',
  /** Withdraw access from a previous recipient. */
  Revoke: 'revoke',
  /** Mark a grant that still permits use. */
  Granted: 'granted',
  /** Mark a grant withdrawn after an earlier change. */
  Revoked: 'revoked',
  /** Record an administrator withdrawing a grant. */
  GrantRevoked: 'grant.revoked',
  /** Keep a former member visible on an old grant. */
  Departed: 'departed',
  /** Report that the current state could not be verified. */
  Unavailable: 'unavailable',
  /** Return no trusted receipt for the supplied reference. */
  Unconfirmed: 'unknown',
  /** Choose an assistant that cannot receive new grants. */
  Inactive: 'inactive',
  /** Simulate a lost reply after the write. */
  Lost: 'lost',
  /** Report a changed sequence instead of saving a second event. */
  Conflict: 'conflict',
  /** Change the installation field on a saved receipt. */
  SiloField: 'silo',
  /** Change the recorded actor on a saved receipt. */
  PrincipalField: 'principal',
  /** Refuse a write when the recipient changes during the check. */
  Changed: 'target_changed',
  /** Describe the reviewed tool independently of the catalogue. */
  Description: 'Read a record',
  /** Permit an approved tool without an additional prompt. */
  Allow: 'allow',
  /** Refuse use of this tool. */
  Block: 'block',
  /** Require manual approval. */
  Ask: 'ask',
  /** Use a tool that does not require an external account. */
  NoAccount: 'none',
  /** Look up the original change after a later edit. */
  Original: 'original',
  /** Require both a requester and an assistant. */
  NeedsAssistant: 'requester_assistant_required',
  /** Recover the original decision to publish. */
  Publication: 'publication-original',
  /** Recover the review recorded before a later change. */
  Review: 'review-original',
  /** Remove the administrator before the reply. */
  Removed: 'removed',
  /** Reduce the administrator to ordinary membership. */
  Demoted: 'demoted',
  /** Simulate a temporary permission service outage. */
  Outage: 'outage',
  /** Keep the original review in effect. */
  Unchanged: 'unchanged',
  /** Mark a connection that cannot be used. */
  Disabled: 'disabled',
  /** Show that no external account is necessary. */
  NotRequired: 'no_account_required',
  /** Wait for a saved grant to reach the projection. */
  Applying: 'applying',
  /** Confirm the gateway observed this configuration. */
  Loaded: 'loaded',
  /** Show the original installation status. */
  Installed: 'registered',
  /** Use an account held by the organisation. */
  Company: 'company',
  /** Keep account checks private when verification fails. */
  NoVerification: 'verification_unavailable',
} as const;
