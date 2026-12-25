/** @file Give all integration requests the same organisation address. */

/** Submit one registration or check its progress through the organisation API. */
export const registrationsUrl = '/api/org/integrations';

/** Keep the server identifier in one path segment when reading or changing its settings. */
export function integrationServerUrl(serverId: string): string
{
  const server = encodeURIComponent(serverId);
  return `${registrationsUrl}/${server}`;
}
