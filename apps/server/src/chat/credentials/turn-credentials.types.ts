/** @file Describe the credentials and initial input issued after Computer turn admission. */
import type { turnCommand } from '@opencrane/computers-lifecycle/turns';
import type { TurnStartReport } from '@opencrane/conversations-admission/types';
import type { acknowledgementFrame } from '@opencrane/conversations-frames';
import type { AdmittedTurnInput } from '@opencrane/conversations-history-replies/initial/types';

/** Build the reply in steps as the turn passes admission and signing. */
export type TurnCredentials = {
  /** Let this Computer act only on the admitted turn. */
  token?: string;
  /** Stop using the grant at this instant. */
  expiresAt?: number;
  /** Use the selected model when resuming work. */
  model?: string;
  /** Explain why Server withheld credentials. */
  refused?: string;
  /** Carry the history that this assistant is allowed to use. */
  context?: AdmittedTurnInput['history'];
  /** Include the original input when the Computer starts a private thread. */
  initialInput?: string;
};

/** Identify the computer report even when the reply contains a refusal. */
export type ReportAcknowledgement = TurnCredentials & {
  /** Identify the frame that acknowledges a report. */
  type: typeof acknowledgementFrame;
  /** Match this reply to the report in the Computer journal. */
  sequence: number;
  /** Tell the Computer when it may submit the same report again. */
  retryable?: boolean;
};

/** Link a reported start to its admitted turn and the reply waiting on the socket. */
export interface TurnCredentialDelivery
{
  /** Check this start against the saved command before signing. */
  report: TurnStartReport;
  /** Use the Computer and requester that the command admitted. */
  binding: NonNullable<Awaited<ReturnType<typeof turnCommand>>>;
  /** Fill in the grant or the reason for refusing it. */
  acknowledgement: TurnCredentials;
  /** Send private input once, after the final access check. */
  deliverInitial: (reply: object) => void;
}
