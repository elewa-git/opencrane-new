/** @file Format dates and labels shared by Web stores and their presentation helpers. */

/** Address the current member directly when their display name is unavailable. */
export const currentMemberName = 'You';

const UTC_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  timeZone: 'UTC', hourCycle: 'h23',
};

/** Convert the recorded duration to whole seconds for the transcript. */
const millisecondsPerSecond = 1000;

/** Show elapsed whole seconds without displaying negative durations. */
export function elapsedSeconds(start: string, end: string): number
{
  const elapsed = Date.parse(end) - Date.parse(start);
  const seconds = Math.round(elapsed / millisecondsPerSecond);
  return Math.max(0, seconds);
}

/** Show the same UTC time for a saved action in every time zone. */
export function utcDateTime(iso: string): string
{
  return `${new Date(iso).toLocaleString('en-GB', UTC_DATE_OPTIONS)} UTC`;
}

/** Show saved activity in the reader's local time. */
export function shortTime(value: string): string
{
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

/** Show the time of the last check in UTC on a 24-hour clock. */
export function checkTimeLabel(checkedAt: string): string
{
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  };
  const date = new Date(checkedAt);
  return date.toLocaleTimeString('en-GB', options);
}
