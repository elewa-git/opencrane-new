/** @file Tell the chat display when to append a checked row, refresh or clear private data. */

import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

/** Changes to the people who can read a direct or group conversation. */
export const ParticipantEvent = {
  /** Show the new participant when the browser knows their name. */
  Added: 'participant.added',
  /** End access immediately when the current member has been removed. */
  Removed: 'participant.removed',
} as const;

/** Expose only the two checked fields the participant list and access check need. */
export type ParticipantChange = {
  /** Identify an addition or removal from the checked message. */
  type: typeof ParticipantEvent[keyof typeof ParticipantEvent];
  /** Keep the saved member ID even if the browser has never seen this person. */
  participantId: string;
};

/** Decide how a direct chat should react to one message on the live connection. */
export const DirectUpdateKind = {
  /** Leave the visible conversation unchanged. */
  Ignore: 'ignore',
  /** Clear protected content immediately because this viewer lost access. */
  AccessChanged: 'access_changed',
  /** Fetch a new history page when positions no longer follow one another. */
  Reload: 'reload',
  /** Accept the next row for this conversation and generation. */
  Append: 'append',
} as const;

/** Attach a participant change only to the accepted row that carried it. */
export type DirectUpdate =
  | {
    /** The message needs no change to the current conversation. */
    kind: typeof DirectUpdateKind.Ignore;
  }
  | {
    /** Remove protected content before handling another update. */
    kind: typeof DirectUpdateKind.AccessChanged;
  }
  | {
    /** Refresh history when the next row cannot be confirmed. */
    kind: typeof DirectUpdateKind.Reload;
  }
  | {
    /** Accept the next row from the current conversation. */
    kind: typeof DirectUpdateKind.Append;
    /** Include the checked row in the transcript. */
    row: ChatRow;
    /** Update the list of people only for a recorded addition or removal. */
    participant?: ParticipantChange;
  };
