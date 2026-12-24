/** @file Describe the capture request and evidence shown beside a screenshot. */

import { sharedStateKindSchema } from '@opencrane/protocol';

import { TurnAuthor } from '../../conversations/chat-state.types';
import type { PresentationState } from '../../presentation';

/** Track the browser's request separately from the saved screenshot in the transcript. */
export const CapturePhase = {
  /** No screenshot request is pending. */
  Idle: 'idle',
  /** Wait for the current submission to finish. */
  Saving: 'saving',
  /** Server confirmed a new or previously saved file. */
  Saved: 'saved',
  /** A scan refusal may also appear as a saved conversation entry. */
  Rejected: 'rejected',
  /** Server reported a failure. Only a marked retry can use the same command. */
  Failed: sharedStateKindSchema.enum.failed,
  /** Check access before trying to read files in the conversation again. */
  AccessChanged: sharedStateKindSchema.enum.access_changed,
  /** Check history before the member can submit another screenshot. */
  Unknown: sharedStateKindSchema.enum.unknown,
} as const;

/** Keep the displayed author separate from the identity that grants access to the file. */
export const FileCreator = {
  /** The person using this page. */
  You: TurnAuthor.You,
  /** Another member of this conversation. */
  Participant: 'participant',
  /** A file produced by the assistant. */
  Assistant: 'assistant',
} as const;

/** Name the visible creator without revealing a member identifier. */
export type FileCreator = typeof FileCreator[keyof typeof FileCreator];

/** Only a person can request a screenshot. */
export type ScreenshotCreator = Exclude<FileCreator, typeof FileCreator.Assistant>;

/** Keep a saved file id or the original command needed to check an uncertain reply. */
export type CaptureState =
  | { phase: typeof CapturePhase.Idle }
  | { phase: typeof CapturePhase.Saving; commandId: string }
  | { phase: typeof CapturePhase.Saved; fileId: string; repeated: boolean }
  | { phase: typeof CapturePhase.Rejected; fileId: string; answeredAt: string }
  | { phase: typeof CapturePhase.Failed; commandId: string; answeredAt: string; sameKeyRetry: boolean }
  | { phase: typeof CapturePhase.AccessChanged; answeredAt: string; signIn: boolean }
  | {
    phase: typeof CapturePhase.Unknown; commandId: string; startedAt: string;
    checkedAt?: string; checkFailedAt?: string;
  };

/** Explain the current capture and whether the member can safely try again. */
export interface CaptureViewModel {
  kind: PresentationState;
  message: string;
  detail: string;
  evidenceAt?: string;
  timestamp?: string;
  safeToRetry: boolean;
  repeatAvailable: boolean;
}

/** Describe the computer and dimensions taken from a saved screenshot attachment. */
export interface ScreenshotFacts {
  computerId: string;
  generation: number;
  capturedAt: string;
  width: number;
  height: number;
  size: number;
}
