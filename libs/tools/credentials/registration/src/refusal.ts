/** @file Share the safe identity failure without loading account or policy readers. */

/** Report an unverified identity to the account route without returning the underlying failure. */
export class BearerIdentityRefused extends Error
{
}

/** Report that the approved tool cannot currently verify this personal account. */
export const unavailableIdentity = 'Identity check unavailable';
