/** @file Describe the capture request and evidence shown beside a screenshot. */

import { sharedStateKindSchema } from '@opencrane/protocol';

import { TurnAuthor } from '../../conversations/chat-state.types';
import type { PresentationState } from '../../../src/app/core/presentation.types';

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

/** Map capture progress to the status banner shown in the chat. */
export const CaptureNotice = {
  /** The computer is still saving the screenshot. */
  Applying: 'applying',
  /** A saved capture can now be opened from Files. */
  Confirmed: 'confirmed',
  /** The scan rejected this screenshot. */
  Refused: 'refused',
} as const satisfies Record<string, PresentationState>;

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
  | {
    /** Allow a fresh capture in the current conversation. */
    phase: typeof CapturePhase.Idle;
  }
  | {
    /** Wait for Server before starting another capture. */
    phase: typeof CapturePhase.Saving;
    /** Identify the in-flight request. */
    commandId: string;
  }
  | {
    /** Report the saved screenshot. */
    phase: typeof CapturePhase.Saved;
    /** Find the saved image in the conversation. */
    fileId: string;
    /** Explain when Server returned a screenshot the member already knew about. */
    repeated: boolean;
  }
  | {
    /** Stop after a scan refusal. */
    phase: typeof CapturePhase.Rejected;
    /** Match the saved refusal when Server returned a reference. */
    fileId: string;
    /** Show when the browser received the refusal. */
    answeredAt: string;
  }
  | {
    /** Explain that Server did not save the screenshot. */
    phase: typeof CapturePhase.Failed;
    /** Keep the original request reference for a permitted retry. */
    commandId: string;
    /** Record when the browser received the failure. */
    answeredAt: string;
    /** Permit a retry with the same reference only after a recoverable failure. */
    sameKeyRetry: boolean;
  }
  | {
    /** Stop offering captures while access is uncertain. */
    phase: typeof CapturePhase.AccessChanged;
    /** Show when Server refused access. */
    answeredAt: string;
    /** Prompt for sign-in only if the session ended. */
    signIn: boolean;
  }
  | {
    /** Check Files before repeating a request that may already have succeeded. */
    phase: typeof CapturePhase.Unknown;
    /** Preserve the original reference to avoid creating a second file. */
    commandId: string;
    /** Reject status replies from a previous uncertain capture. */
    startedAt: string;
    /** Allow a repeat only once Files has been read successfully. */
    checkedAt?: string;
    /** Explain when the latest Files check failed without granting a retry. */
    checkFailedAt?: string;
  };

/** Explain the current capture and whether the member can safely try again. */
export interface CaptureViewModel
{
  /** Choose the shared notice that matches this request. */
  kind: PresentationState;
  /** Summarise what the member can do now. */
  message: string;
  /** Explain recovery and include the original reference where needed. */
  detail: string;
  /** Use the saved capture time when a matching attachment exists. */
  evidenceAt?: string;
  /** Report the time of a refusal or failure separately from capture time. */
  timestamp?: string;
  /** Allow a retry only after a recoverable failure. */
  safeToRetry: boolean;
  /** Offer the original command after checking an uncertain reply. */
  repeatAvailable: boolean;
}

/** Describe the computer and dimensions taken from a saved screenshot attachment. */
export interface ScreenshotFacts
{
  /** Name the computer the member was watching. */
  computerId: string;
  /** Identify the running instance of that computer. */
  generation: number;
  /** Give the capture time recorded with the saved attachment. */
  capturedAt: string;
  /** Show the horizontal size in pixels. */
  width: number;
  /** Show the vertical size in pixels. */
  height: number;
  /** Show the number of bytes in the saved image. */
  size: number;
}
