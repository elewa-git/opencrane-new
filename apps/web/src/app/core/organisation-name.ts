/** @file Read the organisation's name from the page that Server delivered. */
/** Return an empty name when the page has none, so each screen can show its own wording. */
export function organisationName(): string {
  const meta = document.querySelector<HTMLMetaElement>('meta[name=opencrane-org]');
  return meta?.content.trim() ?? '';
}
