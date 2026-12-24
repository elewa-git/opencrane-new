/** @file Describe which content and recovery actions the preview dialog can show. */

import { sharedStateKindSchema } from '@opencrane/protocol';

import type { PresentationState } from '../../../src/app/core/presentation.types';

/** Tell the dialog which viewer can safely display a checked response. */
export const PreviewKind = {
  /** Show a raster image or use Server's sandboxed SVG route. */
  Image: 'image',
  /** Embed only a local PDF created from the checked bytes. */
  Pdf: 'pdf',
  /** Display the contents as escaped text. */
  Text: 'text',
  /** Offer the original link only if the workspace allows downloads. */
  Download: 'download',
} as const;

/** Ask for a fresh access check separately from retrying a failed read. */
export const PreviewAction = {
  /** Ask the workspace to check access before reading again. */
  CheckAccess: 'access',
  /** Read the same file again after a temporary failure. */
  Retry: 'retry',
} as const;

/** Keep statuses in sync with the states understood by the shared notice. */
export const PreviewStatus = {
  /** Wait for Server to check access and return the file. */
  Checking: sharedStateKindSchema.enum.checking,
  /** Show the checked file or its available download action. */
  Ready: sharedStateKindSchema.enum.ready,
  /** Recheck access in the workspace before another read. */
  AccessChanged: sharedStateKindSchema.enum.access_changed,
  /** Offer another read after a temporary failure. */
  Failed: sharedStateKindSchema.enum.failed,
  /** Explain why the preview is unavailable. */
  Refused: 'refused',
} as const satisfies Record<string, PresentationState>;

/** Keep the recovery action with its explanation when Server cannot show a file. */
export interface PreviewFailure
{
  /** Choose the notice appropriate for the reason the read stopped. */
  readonly status: typeof PreviewStatus.AccessChanged
    | typeof PreviewStatus.Failed
    | typeof PreviewStatus.Refused;
  /** Give the member a safe explanation for the failure. */
  readonly message: string;
  /** Offer recovery when the dialog can make progress. */
  readonly action?: typeof PreviewAction[keyof typeof PreviewAction];
}

/** Supply only the data used by the chosen viewer. */
export type FilePreview =
  | {
    /** Display a checked image inside the dialog. */
    kind: typeof PreviewKind.Image;
    /** Use a local image address or the protected SVG route. */
    url: string;
  }
  | {
    /** Embed a checked PDF in the document viewer. */
    kind: typeof PreviewKind.Pdf;
    /** Use a local address that the store releases on close. */
    url: string;
  }
  | {
    /** Render the contents as plain text. */
    kind: typeof PreviewKind.Text;
    /** Use the decoded file contents without interpreting markup. */
    text: string;
  }
  | {
    /** Leave files without a safe inline viewer to the download action. */
    kind: typeof PreviewKind.Download;
  };
