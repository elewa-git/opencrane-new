/** @file Describe one turn's authorised HTTPS request and the page returned by the gateway. */
import type { ProxyGrant } from '../gateway/tools/proxy.types.ts';

/** Details that bind a page request to the active turn. */
export interface WebFetchInput {
  /** Requested HTTPS address. */
  url: string;
  /** Codex thread that requested the page. */
  thread: string;
  /** Permission to make the request on this turn. */
  grant: ProxyGrant;
  /** Gateway that checks access to the destination. */
  gateway: string;
  /** Cancellation requested by the caller. */
  signal: AbortSignal;
}
/** Page data available to the Web command. */
export interface WebFetchResult {
  /** HTTP status returned by the site. */
  status: number;
  /** Media type of the response. */
  contentType: string;
  /** Page contents encoded for the local exchange. */
  bytes: string;
}
