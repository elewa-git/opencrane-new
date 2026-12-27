/** @file Describe how a browser should store a session or sign-in cookie. */

/** Choose the lifetime, path and browser protections for one response cookie. */
export interface CookieAttributes
{
  /** Hide the cookie from page scripts unless they need to read it. */
  httpOnly?: boolean;
  /** Require HTTPS unless local development explicitly allows HTTP. */
  secure?: boolean;
  /** Limit requests to this path, defaulting to the whole site. */
  path?: string;
  /** Omit for the browser session or use zero to clear the cookie. */
  maxAgeSeconds?: number;
}
