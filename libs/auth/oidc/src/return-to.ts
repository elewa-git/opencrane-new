/** @file Keep a returning browser on the same website after sign-in. */
import { URL } from 'node:url';

/** Resolve relative destinations without connecting to a real website. */
const baseOrigin = 'http://opencrane-auth.invalid';

/** Send the person home when the requested destination cannot be used. */
const home = '/';

/**
 * Keep a safe same-origin path to use after login.
 * Use the browser checks from OpenCrane 1 (10abd0ef6).
 *
 * Return `/` for an outside URL, a path that looks like another host, unsafe
 * characters or an empty value. Otherwise keep the path, query and fragment.
 * This stops a crafted `returnTo` value sending someone to another site.
 */
export function sanitizeReturnTo(returnTo: string | undefined): string
{
  if (!returnTo)
  {
    return home;
  }
  let resolved: URL;
  try
  {
    resolved = new URL(returnTo, baseOrigin);
  }
  catch
  {
    return home;
  }
  if (resolved.origin !== baseOrigin)
  {
    return home;
  }
  // Removing dot segments can turn `/.//evil.example` into `//evil.example`.
  // Browsers read that as another host, so reject it.
  if (resolved.pathname.startsWith('//'))
  {
    return home;
  }
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}
