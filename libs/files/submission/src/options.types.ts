/** @file Limit what file submission can ask of the event store, object store and scanner. */

import type { ParticipationOptions } from '@opencrane/conversations';
import type { ScanVerdict } from './scanner.ts';

/** Allow submission to store the checked bytes without access to downloads or deletion. */
export interface FileOptions extends Pick<ParticipationOptions, 'store' | 'silo'> {
  /** Give submission write access to a single object at a time. */
  objects: {
    /** Save the bytes and their scan metadata under the supplied key. */
    putObject(bucket: string, key: string, bytes: Buffer, size: number,
      metadata: Record<string, string>): Promise<unknown>;
  };
  /** Return a way to check that the scan still applies when the file is recorded. */
  scan(bytes: Buffer, binding: { silo: string; fileId: string }):
    Promise<() => ScanVerdict | Promise<ScanVerdict>>;
}
