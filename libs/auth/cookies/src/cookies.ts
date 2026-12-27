/** @file Read browser cookies and prepare the headers used to set or clear them in Server. */
import type { CookieAttributes } from './cookies.types.ts';

/** Apply the cookie to requests anywhere on the site unless the caller narrows the path. */
const sitePath = '/';

/** Prevent page scripts from reading a protected cookie. */
const httpOnly = 'HttpOnly';

/** Keep the browser from sending a cookie over plain HTTP. */
const secure = 'Secure';

/** Allow the browser to return a cookie on a top-level GET after signing in elsewhere. */
const sameSite = 'SameSite=Lax';

/** Tell the browser to remove the cookie immediately. */
const expireNowSeconds = 0;

/** Build a Set-Cookie value from a name and value already suitable for a response header. */
export function serializeCookie(
  name: string,
  value: string,
  attributes: CookieAttributes = {},
): string
{
  const path = attributes.path ?? sitePath;
  const parts = [`${name}=${value}`, `Path=${path}`];
  if (attributes.maxAgeSeconds !== undefined)
    parts.push(`Max-Age=${attributes.maxAgeSeconds}`);
  if (attributes.httpOnly !== false)
    parts.push(httpOnly);
  if (attributes.secure !== false)
    parts.push(secure);
  parts.push(sameSite);
  return parts.join('; ');
}

/** Expire the named cookie at its original path, using the same browser protections. */
export function clearCookie(
  name: string,
  attributes: Pick<CookieAttributes, 'path' | 'secure' | 'httpOnly'> = {},
): string
{
  const removal = { ...attributes, maxAgeSeconds: expireNowSeconds };
  return serializeCookie(name, '', removal);
}

/** Keep all matching values in request order so the caller can check each candidate. */
export function cookieValues(header: string | undefined, name: string): string[]
{
  const values: string[] = [];
  if (!header)
    return values;

  const segments = header.split(';');
  for (const part of segments)
  {
    const separator = part.indexOf('=');
    if (separator === -1)
      continue;

    const rawName = part.slice(0, separator);
    if (rawName.trim() !== name)
      continue;

    const rawValue = part.slice(separator + 1);
    const value = safeDecode(rawValue.trim());
    values.push(value);
  }
  return values;
}

/** Keep a malformed percent escape intact for the session reader to check. */
function safeDecode(value: string): string
{
  try
  {
    return decodeURIComponent(value);
  }
  catch
  {
    return value;
  }
}
