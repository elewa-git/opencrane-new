/** @file Keep the scanner and upload handler in agreement about the saved verdict. */
import type { FileScanResult } from '@opencrane/events-files/names';

/** Keep the scanner's admission result compatible with saved uploads and refusals. */
export type ScanVerdict = typeof FileScanResult[keyof typeof FileScanResult];

/** Supply trusted scanner settings from the service that requests a scan. */
export interface ScannerSettings
{
  /** Send bytes only to this installation's HTTPS scan endpoint. */
  url: string | undefined;
  /** Verify the scanner with the installation's certificate authority. */
  caFile: string | undefined;
  /** Obtain the signing key for a short-lived scan pass. */
  privateKeyPath: string | undefined;
  /** Identify the service that signs scan passes. */
  issuer: string | undefined;
  /** Pin one approved scanner release when there is no mounted list. */
  manifestDigest?: string | undefined;
  /** Recheck the mounted list before accepting a result, including during an upgrade. */
  approvedManifestFile?: string | undefined;
  /** Bind the scan and the pass to the same installation. */
  silo: string;
}

/** Identify the upload whose bytes and scan result must agree. */
export interface UploadBinding
{
  /** Refuse a result produced for a different installation. */
  silo: string;
  /** Match this submission to the file named in the reply. */
  fileId: string;
}
