/** @file Name the controls a direct chat can ask to focus after a render. */

/** Select one pending destination in the order the page should handle it. */
export const DirectFocus = {
  /** Let the member continue typing after the selected chat loads. */
  Composer: 'composer',
  /** Announce an access change when the conversation is no longer visible. */
  Access: 'access',
  /** Return to the control that opened the list of participants. */
  Participants: 'participants',
} as const;

/** Identify a destination without retaining a reference to its page element. */
export type DirectFocus = typeof DirectFocus[keyof typeof DirectFocus];
