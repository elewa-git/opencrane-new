import type { GroupOptions } from '@opencrane/people';
import type { ParticipationOptions } from './options.ts';

/** Look up a signed-in member before checking their access to a conversation. */
export interface MemberOptions extends ParticipationOptions {
  feed: GroupOptions['feed'];
}

export interface MemberChecks {
  write: boolean;
  conversationId?: string | undefined;
  allowApplying?: boolean;
}
