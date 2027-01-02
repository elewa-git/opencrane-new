/** @file Describe how far one member has got through the survey and welcome. */
import type { WelcomeVariant, WelcomeAssignment } from '@opencrane/events-agents-onboarding/names';
import type { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';

/** Describe one encrypted survey answer and the event that saved it. */
export type SavedStep = {
  /** Number the question from one to four. */
  step: number;
  /** Hold the encrypted answer. */
  ciphertext: string;
  /** Identify the exact encrypted answer. */
  ciphertextDigest: string;
  /** Name the key that opens the answer. */
  keyId: string;
  /** Identify the event that saved the answer. */
  eventId: string;
  /** Identify the request that saved it, so that a retry can be recognised. */
  commandId: string;
  /** Show when the answer was saved. */
  time: string;
  /** Locate the event in the event log. */
  position: number;
};

/** Describe the current survey answers, the chosen persona and the welcome. */
export type Survey = {
  /** Count survey attempts, starting at one. */
  generation: number;
  /** Hold the answers of the current attempt in order. */
  steps: SavedStep[];
  /** Name the next question, or null when all four are answered. */
  nextStep: number | null;
  /** Give the last event applied to this member’s settings. */
  position: number;
  /** Show that the member chose to skip the survey. */
  skipped?: boolean;
  /** Name the persona revision made from the current answers. */
  currentRevision?: number;
  /** Identify the event that saved the current revision. */
  currentRevisionId?: string;
  /** Count every persona revision, including those from earlier attempts. */
  revisionCount?: number;
  /** Name the revision that the member approved last. */
  approvedRevision?: number;
  /** Identify the event that saved the approved revision. */
  approvedRevisionId?: string;
  /** Show when the member approved it. */
  approvedTime?: string;
  /** Hold the welcome, once it has started. */
  welcome?: {
    /** Identify the welcome by the event that started it. */
    welcomeId: string;
    /** Name the wording that this welcome uses. */
    scriptVersion: 'welcome-v1';
    /** Say whether an assistant leads the welcome. */
    variant: typeof WelcomeVariant.Assistant | typeof WelcomeVariant.WithoutAssistant;
    /** Say whether the member had an assistant when the welcome started. */
    assignmentStatus: typeof WelcomeAssignment.Assigned | typeof WelcomeAssignment.NotRequested
      | typeof WelcomeAssignment.Provisioning;
    /** Name the survey attempt that led to this welcome. */
    generation: number;
    /** Name the approved persona revision, or null without an assistant. */
    revision: number | null;
    /** Identify the event that saved that revision, or null without an assistant. */
    revisionId: string | null;
    /** Name the assistant that leads the welcome, if there is one. */
    assistantId: string | null;
    /** Show when the welcome started. */
    startedAt: string;
    /** Count the answers given. The current wording asks for one. */
    answered: number;
    /** Say whether the welcome awaits an answer, awaits completion or is finished. */
    status: typeof WelcomeStatus.Active | typeof WelcomeStatus.Pending | typeof WelcomeStatus.Completed;
    /** Show when the welcome finished. */
    completedAt?: string;
    /** Locate the event that finished it. */
    completionPosition?: number;
    /** Identify the answer that finished it. */
    finalAnswerId?: string;
    /** Show that the member moved the finished welcome to their archive. */
    archived?: boolean;
    /** Locate the latest archive choice. */
    archivePosition?: number;
    /** Hold the encrypted answers. */
    answers: {
      /** Identify the event that saved the answer. */
      eventId: string;
      /** Identify the request that saved it, so that a retry can be recognised. */
      commandId: string;
      /** Locate the event in the event log. */
      position: number;
      /** Hold the encrypted answer. */
      encrypted: string;
      /** Identify the exact encrypted answer. */
      encryptedDigest: string;
      /** Name the key that opens the answer. */
      keyRef: string;
    }[];
  };
};
