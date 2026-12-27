/** @file Describe how a browser should store a session or sign-in cookie. */

/** Choose the lifetime, path and browser protections for one response cookie. */
export interface CookieAttributes {
  /** Defaults to true. Set false only for a cookie JavaScript must read. */
  httpOnly?: boolean;
  /** Defaults to true. Set false only for local http:// development. */
  secure?: boolean;
  /** Limit requests to this path, defaulting to the whole site. */
  path?: string;
  /** Omit for a session-only cookie; 0 clears it. */
  maxAgeSeconds?: number;
}
