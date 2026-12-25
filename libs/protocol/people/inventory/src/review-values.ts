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
