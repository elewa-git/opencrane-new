/** @file Share loading and refusal states between the app list and saved profiles. */

import {
  personalConnectionSettingsSchema,
  personalProfileMetadataSchema,
} from '@opencrane/protocol/personal-connections';

/**
 * Choose what a member sees while reading a tool or connection list.
 * These states stay in the browser. A failed refresh can leave dated rows visible,
 * but a refusal removes the private list.
 */
export const ToolListState = {
  /** Wait for the list before reporting that it is empty. */
  Loading: 'loading',
  /** Show the checked rows, including a confirmed empty list. */
  Ready: 'ready',
  /** Offer a retry after a failed read. */
  Failed: 'failed',
  /** Hide the saved rows when the current session loses access. */
  Access: 'access',
} as const;

/** Limit the two lists to the states their templates can show. */
export type ToolListState = typeof ToolListState[keyof typeof ToolListState];

/** Match each connection to the sign-in methods accepted by the provider settings. */
export const ProfileAuthentication = personalConnectionSettingsSchema.shape.authentication
  .unwrap().enum;

/** Offer actions only for the profile status the server confirmed. */
export const ProfileStatus = personalProfileMetadataSchema.shape.status.enum;
