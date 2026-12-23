/** Give a new chat command its own id to keep across retries and checks. */
export function newDirectCommandId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
