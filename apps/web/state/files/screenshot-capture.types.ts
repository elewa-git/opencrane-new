import type { PresentationState } from '../presentation';

/** Keep a saved file id or the original command needed to check an uncertain reply. */
export type CaptureState =
  | { phase: 'idle' }
  | { phase: 'saving'; commandId: string }
  | { phase: 'saved'; fileId: string; repeated: boolean }
  | { phase: 'rejected'; fileId: string; answeredAt: string }
  | { phase: 'failed'; commandId: string; answeredAt: string; sameKeyRetry: boolean }
  | { phase: 'access_changed'; answeredAt: string; signIn: boolean }
  | {
    phase: 'unknown'; commandId: string; startedAt: string;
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
