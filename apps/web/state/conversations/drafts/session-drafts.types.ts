/** @file Describe how an assistant draft keeps its chosen plan through a send. */

/** Distinguish a deliberate choice from an offer waiting for confirmation. */
export const DraftPayment = {
  /** Use the organisation model and its allowance. */
  Organisation: 'organisation',
  /** Ask the provider to check a personal plan. */
  Trial: 'test',
  /** Wait for the result before allowing another trial. */
  TrialSent: 'test_sent',
  /** Use the personal plan that the member chose. */
  Plan: 'plan',
  /** Require another explicit choice after a refusal. */
  Refused: 'refused',
} as const;

/** Keep the plan offer only when a member chose a personal plan or test. */
export type PaymentChoice =
  | {
      /** No personal plan can be charged for this choice. */
      payment: typeof DraftPayment.Organisation | typeof DraftPayment.TrialSent | typeof DraftPayment.Refused;
    }
  | {
      /** Use only the plan or trial the member selected. */
      payment: typeof DraftPayment.Trial | typeof DraftPayment.Plan;
      /** Detect a replaced or expired offer. */
      offerId: string;
    };

/** Track the result of a message sent with a personal payment choice. */
export const PlanProgress = {
  /** No final report has arrived. */
  Waiting: 'waiting',
  /** Check the offer before allowing another attempt. */
  Failed: 'failed',
  /** Present the result without repeating the check. */
  Checked: 'checked',
} as const;

/** Match a reply to the message that used a personal plan. */
export type PlanTurn = {
  /** Match the server’s report to this message. */
  id: string;
  /** Distinguish a test message from a confirmed plan. */
  trial: boolean;
  /** Prevent an unrelated completion from confirming a new offer. */
  state: typeof PlanProgress[keyof typeof PlanProgress];
};
