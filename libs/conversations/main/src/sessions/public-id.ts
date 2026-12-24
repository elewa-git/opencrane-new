/** @file Separate member chat requests from private routine sessions. */
/** Keep identifiers reserved for worker preparation out of public chat requests. */
export function isPublicChatId(value: string) {
  // Reserve both routine-session- and its routine-session-create- subset for worker preparation.
  return !value.startsWith('routine-session-');
}
