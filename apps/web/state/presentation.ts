import type { SharedStateKind } from '@opencrane/protocol';

// Change labels for the screen only. Saved events and HTTP states keep their names.
export type PresentationState = SharedStateKind | 'applying' | 'confirmed' | 'paused'
  | 'blocked' | 'refused' | 'removed' | 'waiting' | 'scheduled' | 'expired';

const UTC_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  timeZone: 'UTC', hourCycle: 'h23',
};

/** Show the same UTC time for a saved action in every time zone. */
export function utcDateTime(iso: string): string {
  return `${new Date(iso).toLocaleString('en-GB', UTC_DATE_OPTIONS)} UTC`;
}

/** Show saved activity in the reader's local time. */
export function shortTime(value: string): string {
  const date = new Date(value);
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** Display a local label only when the supplied code names an entry in this list. */
export function knownLabel(
  labels: Readonly<Record<string, string>>,
  code: string | undefined,
  fallback: string,
): string
{
  // A new server code can match a property inherited from Object.prototype.
  if (!code || !Object.hasOwn(labels, code))
    return fallback;
  return labels[code] ?? fallback;
}
