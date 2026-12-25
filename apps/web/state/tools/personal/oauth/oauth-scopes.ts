/** @file Explain the access a provider requests before a member signs in. */

const identity = new Map([
  ['openid', 'Confirm your identity'],
  ['email', 'Read your email address'],
  ['profile', 'Read your basic profile'],
  ['offline_access', 'Keep access when you’re away'],
]);

const graphReads = new Map([
  ['User.Read', 'Read your account profile'],
  ['Mail.Read', 'Read your email'],
  ['Calendars.Read', 'Read your calendar events'],
]);

const graphWrites = new Map([
  ['Mail.ReadWrite', 'Create, read, change and delete email'],
  ['Mail.Send', 'Send email as you'],
  ['Calendars.ReadWrite', 'Create, read, change and delete calendar events'],
]);

const graphPrefix = 'https://graph.microsoft.com/';

// An app name does not identify its provider. Only expand short Graph names
// on Microsoft’s sign-in host. Always show the original scope alongside the hint.
/** Interpret a bare scope as Microsoft Graph only at the Microsoft sign-in origin. */
function graphName(scope: string, destination: URL) {
  if (scope.startsWith(graphPrefix)) return scope.slice(graphPrefix.length);
  if (destination.origin === 'https://login.microsoftonline.com') return scope;
  return '';
}

/**
 * Show the destination host and requested permissions together before the member leaves the site.
 */
export function consentReview(destination: URL, scopes: string[]) {
  /** Flag recognised write access and leave unknown scopes visible for the member to check. */
  function explain(scope: string) {
    const graph = graphName(scope, destination);
    const write = graphWrites.get(graph);
    const label = write ?? graphReads.get(graph) ?? identity.get(scope);
    return { scope, label: label ?? 'Check with the app', write: Boolean(write) };
  }
  return { href: destination.href, host: destination.host, permissions: scopes.map(explain) };
}
