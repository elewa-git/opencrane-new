/** @file Identify the public TLS credentials pinned to one Helm revision. */

/** Older installations can predate the key check listener and both of its private Secrets. */
export interface KeyCheckRelease
{
  /** Match the CA and both public leaves before using either role. */
  keyCheckFingerprint?: string | undefined;
  /** Select a staged replacement. The first pair uses the original names. */
  keyCheckRevision?: string | undefined;
}
