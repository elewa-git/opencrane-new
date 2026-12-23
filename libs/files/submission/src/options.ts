import type { ParticipationOptions } from '@opencrane/conversations';
import type { ScanVerdict } from './scanner.ts';

/** Allow submission to store the checked bytes without access to downloads or deletion. */
export interface FileOptions extends Pick<ParticipationOptions, 'store' | 'silo'> {
  objects: {
    putObject(bucket: string, key: string, bytes: Buffer, size: number,
      metadata: Record<string, string>): Promise<unknown>;
  };
  scan(bytes: Buffer, binding: { silo: string; fileId: string }):
    Promise<() => ScanVerdict | Promise<ScanVerdict>>;
}
