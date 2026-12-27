/** @file Keep the scanner and upload handler in agreement about the saved verdict. */
import type { FileScanResult } from '@opencrane/events-files/names';

/** Keep the scanner's admission result compatible with saved uploads and refusals. */
export type ScanVerdict = typeof FileScanResult[keyof typeof FileScanResult];
