/** @file Describe how an assistant draft keeps its chosen plan through a send. */

/** Keep the plan offer only when a member chose a personal plan or test. */
export type PaymentChoice =
  | { payment: 'organisation' | 'test_sent' | 'refused' }
  | { payment: 'test' | 'plan'; offerId: string };
/** Match a reply to the message that used a personal plan. */
export type PlanTurn = { id: string; trial: boolean; state: 'waiting' | 'failed' | 'checked' };
