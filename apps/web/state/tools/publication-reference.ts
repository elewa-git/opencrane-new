import { recordIdPattern } from '@opencrane/protocol';
const publicationStoragePrefix = 'integration-publication:';

/** Reject malformed references before putting them in a status request. */
export function isPublicationIdentifier(value: unknown): value is string {
  return typeof value === 'string' && recordIdPattern.test(value);
}

/** Recover only a valid reference saved for this server in this tab. */
export function readStoredPublication(serverId: string): string {
  try {
    const stored = sessionStorage.getItem(publicationStoragePrefix + serverId);
    if (isPublicationIdentifier(stored)) return stored;
    if (stored !== null) removeStoredPublication(serverId);
  } catch {
    // Keep the page usable when browser storage is blocked.
  }
  return '';
}

/** Keep the command ID across reloads in case its reply is lost. */
export function storePublication(serverId: string, commandId: string): void {
  try {
    sessionStorage.setItem(publicationStoragePrefix + serverId, commandId);
  } catch {
    // Keep the reference in memory while this page is open.
  }
}

/** Clear the saved reference for this server alone. */
export function removeStoredPublication(serverId: string): void {
  try {
    sessionStorage.removeItem(publicationStoragePrefix + serverId);
  } catch {
    // The page still clears its in-memory reference.
  }
}
