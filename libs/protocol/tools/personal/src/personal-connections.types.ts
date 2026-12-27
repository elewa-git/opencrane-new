/** @file Describe the account fields Web can display when managing a personal tool. */
import type { z } from 'zod';
import type {
  myToolsSchema,
  pendingPersonalKeySchema,
  personalConnectionNeedsSchema,
  personalConnectionSettingsSchema,
  personalProfileDetailSchema,
  personalProfileListSchema,
  personalProfileMetadataSchema,
  savedPersonalOAuthAttemptSchema,
} from './personal-connections.ts';

/** A single checked account with only the fields available for review. */
export type PersonalProfileDetail = z.infer<typeof personalProfileDetailSchema>;

/** A personal profile in a list, including the last confirmed account selection. */
export type PersonalProfileRow = z.infer<typeof personalProfileListSchema>['rows'][number];

/** One app the selected assistant needs the member or administrator to connect. */
export type PersonalConnectionNeed = z.infer<typeof personalConnectionNeedsSchema>['rows'][number];

/** Describe one visible tool and its connection state. */
export type MyTool = z.infer<typeof myToolsSchema>['rows'][number];

/** Expose the saved account fields a member can see. */
export type PersonalProfileMetadata = z.infer<typeof personalProfileMetadataSchema>;

/** Describe the settings a member can inspect before changing a connection. */
export type PersonalConnectionSettings = z.infer<typeof personalConnectionSettingsSchema>;

/** Identify a pending save or selection without retaining the key. */
export type PendingPersonalKey = z.infer<typeof pendingPersonalKeySchema>;

type SavedOAuthAttempt = z.infer<typeof savedPersonalOAuthAttemptSchema>;
type SavedConsent = Extract<SavedOAuthAttempt, { consentUrl: string }>;

/** Remember which chat to reopen after consent for the intended profile. */
export type PersonalOAuthChat = NonNullable<SavedConsent['chat']>;
