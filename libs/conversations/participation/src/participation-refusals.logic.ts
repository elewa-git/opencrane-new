/** @file Separate a refused conversation from one whose access is still being applied. */

/** Refuse someone who is not a participant, without saying whether the conversation exists. */
export class ParticipationRefused extends Error {}

/** Ask the caller to try again while the permission service applies a recorded join. */
export class ParticipationApplying extends Error {}
