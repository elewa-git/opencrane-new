import type { turnContextFor } from '@opencrane/conversations/turn-context';

/** Use only the history selected for the admitted turn. */
export type AdmittedTurnInput = NonNullable<Awaited<ReturnType<typeof turnContextFor>>>;

/** Build the reply in steps as the turn passes admission and signing. */
export type TurnCredentials = {
  token?: string;
  expiresAt?: number;
  model?: string;
  refused?: string;
  context?: AdmittedTurnInput['history'];
  initialInput?: string;
};

/** Identify the computer report even when the reply contains a refusal. */
export type ReportAcknowledgement = TurnCredentials & {
  type: 'ack';
  sequence: number;
  retryable?: boolean;
};
