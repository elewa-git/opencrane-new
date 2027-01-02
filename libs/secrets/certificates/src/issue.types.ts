/** @file Describe the launcher and signing options supplied for each private certificate. */

/** Run OpenSSL through the launcher supplied by the installer or test. */
export type OpenSsl = (...args: string[]) => Promise<void>;

/** Keep a peer's alternative names and lifetime with its signing request. */
export interface CertificateSettings
{
  /** Give a peer only the roles and alternative names its connection needs. */
  extensions?: string | undefined;
  /** Use a short lifetime unless the installer explicitly requests more days. */
  days?: number | undefined;
}
