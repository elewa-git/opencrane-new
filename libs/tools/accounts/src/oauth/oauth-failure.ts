export interface OAuthUnknownResult {
  status: 'unknown';
  readonly cause?: unknown;
}

/** Keep the original cause private when returning the fixed failure status. */
export function unknownOAuthResult(cause: unknown): OAuthUnknownResult {
  const result: OAuthUnknownResult = { status: 'unknown' };
  // Retain the cause for server diagnostics without adding it to JSON replies or spreads.
  Object.defineProperty(result, 'cause', { value: cause, enumerable: false });
  return result;
}
