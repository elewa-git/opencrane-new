/** @file Describe the saved account owner and any assistants named by that owner. */

/** Read the saved choice without handling the key or the account token. */
export interface PersonalKeyConsent {
  /** Identify the member who owns the personal account. */
  userId: string;
  /** Allow only listed assistants. Older choices omit this list and require proof of ownership. */
  allowedAssistantIds?: string[] | undefined;
}
