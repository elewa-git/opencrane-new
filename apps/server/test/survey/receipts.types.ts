/** @file Keep the shape of bad survey and welcome examples while testing Server’s validation. */

import type { z } from 'zod';

import type { SurveyOperation } from '@opencrane/protocol-agents-survey/choices';
import type { SurveyCommand } from '@opencrane/protocol-agents-survey/types';
import type { WelcomeCommand } from '@opencrane/protocol-agents-welcome/types';

/** Identify the saved revision so a retry can check the same result. */
export type RevisionReceipt =
{
  /** Position of the saved change in the event log. */
  position: number;
  /** Revision number within this survey. */
  revision: number;
  /** Stable identifier for reading the saved text. */
  revisionId: string;
};

/** Keep the command fields but allow malformed answers or a forged identity. */
export type SurveyRequest = Pick<SurveyCommand, 'commandId' | 'generation' | 'expectedPosition'> & {
  /** Save a step, skip setup or start over. */
  operation: SurveyCommand['operation'] | typeof SurveyOperation.Restart;
  /** Send unchecked fields to exercise bounds, control characters and unknown groups. */
  answers?: Record<string, z.core.util.JSONType | undefined>;
};

/** Deliberately send a stale script version to the start route. */
type WelcomeStart = Extract<WelcomeCommand, { variant: string }>;
/** Deliberately send the wrong step number to the answer route. */
type WelcomeAnswer = Extract<WelcomeCommand, { stepNumber: number }>;

/** Only relax the two fields used for malformed welcome examples. */
export type WelcomeRequest = Omit<WelcomeStart, 'scriptVersion'> & {
  /** A current or deliberately stale version of the script. */
  scriptVersion: string;
} | Omit<WelcomeAnswer, 'stepNumber'> & {
  /** The expected first step or an invalid later step. */
  stepNumber: number;
};
