export interface ScannerReleaseInput {
  image: string;
  manifestPath: string;
  approvedSha: string;
  releasePath: string;
}

/** Check the release binding independently of the age of the installed virus list. */
export declare function readReleaseEvidence(
  options: ScannerReleaseInput,
  now: number,
): Promise<unknown>;

export declare function readApprovedRelease(
  options: ScannerReleaseInput,
  now: number,
): Promise<unknown>;
