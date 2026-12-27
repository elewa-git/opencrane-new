/** @file Name the pages a member can open from their personal menu. */
/** Use the same page names for the personal menu and page selection. */
export const PersonalSettingsPage = {
  /** Show the signed-in identity and personal plan. */
  Account: 'account',
  /** Identify the preferences page even while it is unavailable. */
  Preferences: 'preferences',
  /** Open the links to persona setup. */
  Assistant: 'assistant',
  /** Review connections to personal tools. */
  Tools: 'tools',
} as const;

/** Accept only a page that the personal menu offers. */
export type PersonalSettingsPage = typeof PersonalSettingsPage[keyof typeof PersonalSettingsPage];
