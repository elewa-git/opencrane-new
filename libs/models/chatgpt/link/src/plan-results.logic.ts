/**
 * @file
 * Remember whether each member's plan has answered.
 *
 * A result counts only for the same sign-in and model. Results are kept in memory, so a restart
 * forgets them.
 */
import { AnswerField } from '@opencrane/models-requests/values';

import type { AdmitReply, ProviderReply } from './responses.types.ts';
import type { PlanResult } from './models/plan-result.model.ts';

/** Keep each trial and refusal with the same consent, model and in-memory provider. */
export function planResults()
{
  const results = new Map<string, PlanResult>();

  /** A later sign-in or model change cannot inherit a result from an earlier test. */
  function currentResult(owner: string, model: string, consentId: string)
  {
    const result = results.get(owner);
    if (result?.model === model && result.consentId === consentId)
      return result;
    return undefined;
  }

  /** Keep an unfinished tool request from qualifying a trial or clearing its earlier result. */
  function rememberOutcome(owner: string, model: string, consentId: string, outcome: ProviderReply,
    dispatch?: AdmitReply)
  {
    if (outcome.status === AnswerField.Completed) {
      if (!outcome.calls)
        results.set(owner, { consentId, model, tested: true });
    } else if (dispatch) {
      // A failed trial has a result but only a previous success can qualify the plan.
      const tested = currentResult(owner, model, consentId)?.tested ?? false;
      const { conversationId, turnId } = dispatch;
      const refusal = { conversationId, turnId, reason: outcome.status };
      results.set(owner, { consentId, model, tested, refusal });
    }
  }

  return { currentResult, rememberOutcome };
}
