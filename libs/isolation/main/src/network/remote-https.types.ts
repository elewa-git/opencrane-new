/** @file Control how an approved site is resolved, reached and sent a single HTTPS request. */

// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
import type { IncomingMessage, ClientRequest, OutgoingHttpHeaders } from 'node:http';
import type { RequestOptions } from 'node:https';

/** Stop a pending TLS handshake when either the permission or the saved review expires. */
export interface RemoteSendDeadline
{
  /** Bound the time spent checking permission and connecting on the local performance clock. */
  readonly deadline: number;
  /** Refuse to send at or after this UTC time in milliseconds since the Unix epoch. */
  readonly expiresAt: number;
  /** Cancel an unsent request if the caller disconnects while TLS is pending. */
  readonly signal?: AbortSignal;
}

/** Use the caller's resolver, HTTPS connection and time limit for one remote service. */
export interface RemoteNetwork
{
  /** Return every address so a rejected answer cannot be hidden behind a safe one. */
  resolve?: (hostname: string) => Promise<{
    /** Validate every public IP address before choosing one to connect to. */
    address: string;
    /** Preserve the IPv4 or IPv6 family when connecting to the chosen address. */
    family: number;
  }[]>;
  /** Start one HTTPS request to the pinned address using the original hostname. */
  request?: (
    url: URL, options: RequestOptions, callback: (response: IncomingMessage) => void,
  ) => ClientRequest;
  /** Set the overall limit on the remote call, including the response. */
  deadlineMs?: number;
  /** Require TLS authentication before the shorter permission to start a send expires. */
  sendDeadline?: RemoteSendDeadline;
}

/** Choose how a successful HTTPS reply is validated and what a refusal tells the caller. */
export const RemoteReply = {
  /** Require JSON and keep sign-in refusals private. */
  Json: 'json',
  /** Allow an empty successful response when revoking a token. */
  Revocation: 'revocation',
  /** Distinguish a sign-in challenge from a refusal while discovering tools. */
  Discovery: 'discovery',
} as const;

/** Select one supported response check for the current request. */
export type RemoteReply = typeof RemoteReply[keyof typeof RemoteReply];

/** Explain a transport failure without exposing the request, credentials or reply. */
export const RemoteRefusal = {
  /** The approved site had no addresses or a mix that included a private address. */
  UnsafeAddress: 'unsafe_address',
  /** The connection failed before the response could be verified. */
  Network: 'network_refused',
  /** The tool requires sign-in before publishing its catalogue. */
  DiscoverySignIn: 'discovery_sign_in',
  /** The caller cannot inspect this tool's catalogue. */
  DiscoveryDenied: 'discovery_denied',
  /** The current account cannot perform the requested operation. */
  Connection: 'connection_required',
  /** Following a redirect could send private data to a different destination. */
  Redirect: 'redirect_refused',
  /** The response did not meet the caller's protocol. */
  Protocol: 'protocol_refused',
  /** The response exceeded this operation's byte limit. */
  ResponseLimit: 'response_limit',
  /** The caller stopped waiting for an address. */
  DiscoveryTimeout: 'discovery_timeout',
} as const;

/** Restrict refused replies to recognised transport failures. */
export type RemoteRefusal = typeof RemoteRefusal[keyof typeof RemoteRefusal];

/** Send the caller's encoded body with the HTTP headers prepared for exactly those bytes. */
export interface RemotePost
{
  /** Preserve the original form or JSON so a checked request is never encoded a second time. */
  readonly raw: string;
  /** Carry only headers authorised by the caller for the selected site. */
  readonly headers: OutgoingHttpHeaders;
}

/** Limit what the caller accepts from the site after sending a request. */
export interface RemoteResponseChecks
{
  /** Stop buffering before the reply body exceeds this many bytes. */
  readonly maximumBytes: number;
  /** Require JSON by default. Discovery and revocation opt into their own checks. */
  readonly replyType?: RemoteReply;
}
