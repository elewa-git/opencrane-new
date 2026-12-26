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

export type PersonalSettingsPage = typeof PersonalSettingsPage[keyof typeof PersonalSettingsPage];
