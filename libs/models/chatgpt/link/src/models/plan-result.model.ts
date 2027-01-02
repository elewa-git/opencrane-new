/** @file Describe what is remembered about a member's latest try of their plan. */
import type { ChatGptPlanRefusal } from '@opencrane/protocol-models-chatgpt/plan/types';

/** Keep the latest result for one member, tied to a sign-in and a model. */
export type PlanResult = {
  /** Identify the sign-in that was used. A new sign-in starts again without a result. */
  consentId: string;
  /** Name the model that was used. */
  model: string;
  /** Show that the plan has given a complete answer. */
  tested: boolean;
  /** Give the reason and turn when the latest request was refused. */
  refusal?: ChatGptPlanRefusal;
};
