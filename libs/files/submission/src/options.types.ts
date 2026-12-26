/** @file Limit what file submission can ask of the event store, object store and scanner. */

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { FileScanResult } from '@opencrane/events-files/names';

/** Keep the scanner's admission result compatible with saved uploads and refusals. */
export type ScanVerdict = typeof FileScanResult[keyof typeof FileScanResult];

/** Allow submission to store the checked bytes without access to downloads or deletion. */
export interface FileOptions
{
  /** Bind the object and scan result to the silo that accepted the request. */
  silo: string;
  /** Read the conversation history and record the upload outcome. */
  store: EventStore;
  /** Give submission write access to a single object at a time. */
  objects: {
    /** Save the bytes and their scan metadata under the supplied key. */
    putObject(bucket: string, key: string, bytes: Buffer, size: number,
      metadata: Record<string, string>): Promise<StoredObject>;
  };
  /** Return a way to check that the scan still applies when the file is recorded. */
  scan(bytes: Buffer, binding: { silo: string; fileId: string }):
    Promise<() => ScanVerdict | Promise<ScanVerdict>>;
}

/** Describe the storage acknowledgement received before recording an upload. */
interface StoredObject
{
  /** Identify the version of the bytes acknowledged by the object store. */
  etag: string;
  /** Record the version when the bucket retains older uploads. */
  versionId: string | null;
}

/** Require the server to supply an isolated format check before submission scans a file. */
export interface InspectedFileOptions extends FileOptions
{
  /** Resolve to the recognised media type or refuse an unsafe or unsupported file. */
  inspectFile(name: string, bytes: Buffer): Promise<string>;
}
