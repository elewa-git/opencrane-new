/** @file Describe when a chat was last active and how it was closed. */

/** Keep the first close and the latest visible message of a chat. */
export type ConversationActivity = {
  /** Show that the chat is closed. A closed chat no longer changes its activity. */
  closed: boolean;
  /** Locate the latest message or the close. Chat lists use it for their order. */
  latest_activity: string;
  /** Identify the event that closed the chat. */
  closed_event_id: string | null;
  /** Locate the close, so that readers can hide later automated output. */
  closed_position: string | null;
  /** Name the person who closed the chat. */
  closed_by: string | null;
  /** Show when the chat was closed. */
  closed_at: string | null;
};
