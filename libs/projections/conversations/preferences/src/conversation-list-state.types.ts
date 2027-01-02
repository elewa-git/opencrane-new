/** @file Share the saved choices for one member during one period of participation. */

/** Keep a later join separate from the archive and read settings for an earlier join. */
export type ListState = {
  /** Hide the conversation from the member's active list when true. */
  archived: boolean;
  /** Locate the most recent archive choice, or zero before the first one. */
  archivePosition: number;
  /** Locate the change that most recently advanced the read position. */
  readPosition: number;
  /** Identify the latest conversation position this member has read. */
  throughPosition: number;
  /** Match the last read event to its position. */
  throughEventId?: string;
  /** Identify the saved archive event when the member has made a choice. */
  archiveEventId?: string;
  /** Match a retry of the member's last archive command. */
  archiveCommandId?: string;
  /** Identify the event that recorded the latest advance. */
  readEventId?: string;
  /** Match a retry of the command that advanced the read position. */
  readCommandId?: string;
};
