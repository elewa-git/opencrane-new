/** @file Describe the private file operations needed by credential and provider settings. */

/** Keep one private value per reference in a caller-selected directory. */
export interface ProviderSecrets {
  /** Publish a complete value without replacing an earlier file at this reference. */
  save(reference: string, value: string): Promise<void>;
  /** Unlink a retired copy after the caller has checked that it is no longer active. */
  remove(reference: string): Promise<void>;
  /** Read an existing value or report the filesystem failure to the authorised caller. */
  read(reference: string): Promise<string>;
}
