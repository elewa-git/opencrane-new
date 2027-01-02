/** @file Define how the dispatcher asks the image worker to check a saved attempt. */
import type { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type { AppendStatus } from '@opencrane/event-store-receipts';
import type { hostedImageCheckedSchema } from '@opencrane/events-tools-images';

import type { Attempt, Configuration } from './settings.types.ts';

type ImageChecks = z.output<typeof hostedImageCheckedSchema>['checks'];
type IndependentChecks = Pick<ImageChecks, 'signature' | 'licence' | 'vulnerability'>;
type ScannerSettings = Configuration['scanner'] & Pick<Configuration, 'silo'>;

/** Keep each local image check within the limits selected by its verifier. */
export type ImageToolOptions = {
  /** Work in the private inventory directory when the check uses one. */
  cwd?: string;
  /** Provide only the environment variables needed by the offline tool. */
  env: Record<string, string>;
  /** Stop the process once its time limit in milliseconds expires. */
  timeout: number;
  /** Limit captured output in bytes before parsing the report. */
  maxBuffer: number;
};

/** Run a verified local tool and return its report or reject on failure. */
export type RunImageTool = (
  binary: string,
  args: string[],
  options: ImageToolOptions,
) => Promise<{
  /** Read the report from standard output only after a successful exit. */
  stdout: string;
}>;

/** Identify a scan result whose origin the private image walk must still verify. */
export type AuthenticatedImageEvidence = {
  /** Keep the proof inside the installation that requested the check. */
  silo: string;
  /** Identify the registered tool whose image was checked. */
  serverId: string;
  /** Reject a proof issued before a retry. */
  attemptId: number;
  /** Match the manifest that the scanner opened. */
  imageDigest: string;
  /** Identify the Linux architecture of the checked image. */
  platform: string;
  /** Retain the exact malware receipt for comparison at the time of writing. */
  malware: ImageChecks['malware'];
};

type ImageLayer = {
  bytes: Buffer;
  digest: string;
  mediaType: string;
  diffId: string | undefined;
};

type PreparedImage = Attempt & {
  manifest: Buffer;
  config: Buffer;
  layers: ImageLayer[];
};

/** Supply trusted files and check settings for one verified attempt. */
export type Inputs = {
  /** Load the exact image the registration or retry identifies. */
  prepareImage: (attempt: Attempt, signal?: AbortSignal) => Promise<PreparedImage>;
  /** Supply the scanner configuration for this installation. */
  readSettings: () => Promise<ScannerSettings>;
  /** Return evidence for all three checks or no result if a check was unavailable. */
  readIndependentChecks: (attempt: Attempt, signal?: AbortSignal) =>
    Promise<IndependentChecks | undefined>;
};

// Keep the order required by the JavaScript worker, which receives the callbacks individually.
type ScanReaders = [
  prepareImage: Inputs['prepareImage'],
  readSettings: Inputs['readSettings'],
  readIndependentChecks: Inputs['readIndependentChecks'],
  signal?: AbortSignal,
];

/** Indicate whether the worker recorded a decision for this attempt. */
export type ScanResult = {
  /** Only an appended result lets the handler finish the job. */
  status: typeof AppendStatus.Appended | typeof AppendStatus.Unavailable;
};

/** Check the registered tool image and report whether the worker saved a result. */
export type Scan = (
  store: EventStore,
  silo: string,
  serverId: string,
  attemptId: number,
  ...readers: ScanReaders
) => Promise<ScanResult>;
