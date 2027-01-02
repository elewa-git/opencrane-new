/** @file Give the review builder and the reply checks the same limits and permission results. */

/** Bound the number of tool explanations returned for one resource. */
export const maximumToolExplanations = 50;

/** Describe what the latest permission check established for one person or assistant. */
export const CheckedGrant = {
  /** The check confirmed permission at the time of review. */
  Allowed: 'allowed',
  /** The check found no permission to use this resource. */
  Denied: 'denied',
  /** The check could not finish, so access cannot be assumed. */
  Unavailable: 'unavailable',
} as const;

/** Tell a missing record apart from a version that cannot be checked. */
export const HistoryStatus = {
  /** The review verified that this version has no applicable record. */
  Absent: 'absent_on_version',
  /** Saved history exists but this version cannot interpret it. */
  Unsupported: 'unsupported_history',
  /** The review could not establish whether a record exists. */
  Unavailable: CheckedGrant.Unavailable,
} as const;

/** Name a tool's account requirement or explain why its history cannot confirm an account. */
export const ProfileStatus = {
  /** This tool needs no account. */
  NotRequired: 'not_required',
  ...HistoryStatus,
} as const;

/** Record whether the review could confirm a tool or its catalogue is current. */
export const ReviewStatus = {
  /** The check matched the reviewed tool or a catalogue within its validity period. */
  Current: 'current',
  /** The check did not establish a current result. */
  Unavailable: CheckedGrant.Unavailable,
} as const;

/** Identify tool details that can be missing even after the member’s grants were checked. */
export const ToolSection = {
  /** The settings for one or more tools could not be read. */
  Policy: 'tool_policy',
  /** The response could not include every tool. */
  Limits: 'tool_limits',
  /** Current use of the tool could not be checked. */
  Availability: 'use_availability',
} as const;

/** Explain which access or policy check kept a tool from being available. */
export const ToolAccessReason = {
  /** The requester has no confirmed grant for this tool server. */
  NoRequesterGrant: 'missing_requester_grant',
  /** The selected assistant lacks its own grant. */
  NoAssistantGrant: 'missing_assistant_grant',
  /** The requester may not act for this assistant. */
  CannotAct: 'cannot_act_for_assistant',
  /** The permission service could not confirm access. */
  PermissionsUnavailable: 'iam_unavailable',
  /** The gateway has not confirmed which tool settings it loaded. */
  PublicationUnavailable: 'publication_unavailable',
  /** This version cannot load a personal account. */
  ProfileNotSupported: 'profile_not_available_yet',
  /** The account check could not finish. */
  ProfileUnavailable: 'profile_unavailable',
  /** The checked catalogue lacks the requested tool. */
  ToolMissing: 'tool_not_found',
  /** An administrator still needs to review this tool. */
  ReviewRequired: 'review_required',
  /** The reviewed policy blocks this tool. */
  Blocked: 'tool_blocked',
  /** The current settings have not been published. */
  NotPublished: 'not_published',
  /** The last catalogue check is missing or no longer current. */
  CatalogueOutdated: 'catalogue_not_current',
  /** Some access details could not be confirmed. */
  InventoryIncomplete: 'inventory_unavailable',
} as const;
