import type { z } from 'zod';
import type { addonRequestsSchema } from '@opencrane/protocol/addon-requests';
import type {
  keyAssistantListSchema,
  keyAssistantReceiptSchema,
  myToolsSchema,
  personalKeySelectionSchema,
  personalProfileListSchema,
  personalRevokeReceiptSchema,
  savedPersonalKeySchema,
  PersonalConnectionSettings,
} from '@opencrane/protocol/personal-connections';
import type { ChatContext } from '@opencrane/protocol/chat';
import type {
  PersonalProfileDetail,
  PersonalProfileRow,
} from '@opencrane/protocol/personal-connections/types';

/** Reply to one of the three reads that determine which assistants can use a personal key. */
export type AssistantChoicesRead =
  | ChatContext
  | PersonalConnectionSettings
  | z.output<typeof keyAssistantListSchema>;

/** Preserve the server's selection status alongside the change reference and sequence. */
export type AssistantChoicesSave =
  z.output<typeof personalKeySelectionSchema> & z.output<typeof keyAssistantReceiptSchema>;

/** Allow the profile list to carry its saved position alongside the displayed rows. */
export type ProfilePage = z.output<typeof personalProfileListSchema> & {
  generation: number;
  sequence: number;
};

/** Responses shown while reviewing a profile, its assistants and a possible revocation. */
export type ConnectionReply =
  | AssistantChoicesRead
  | ProfilePage
  | PersonalProfileRow
  | z.output<typeof keyAssistantReceiptSchema>
  | z.output<typeof personalRevokeReceiptSchema>
  | { status: 'unavailable' | 'refused' };

/** Replies used to find an app, request one or connect an existing personal key. */
export type MyToolsReply =
  | z.output<typeof myToolsSchema>
  | z.output<typeof addonRequestsSchema>
  | z.output<typeof personalProfileListSchema>
  | PersonalConnectionSettings
  | PersonalProfileDetail
  | z.output<typeof personalKeySelectionSchema>
  | z.output<typeof savedPersonalKeySchema>
  | { status: 'appended' };
