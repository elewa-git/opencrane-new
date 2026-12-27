/**
 * @file
 * Explain why OpenAI refused a request on a member's plan.
 *
 * A confirmed plan limit gives the member a link to their usage page. Anything less certain is
 * reported without guessing.
 */
import { z } from 'zod';

import { chatGptPlanRefusalSchema } from '@opencrane/protocol-models-chatgpt/plan';
import { readResponse } from '@opencrane/secrets-replies';
import { reportFailure } from '@opencrane/models-chatgpt-plan/diagnostics';
import { manageUsageUrl } from '@opencrane/models-chatgpt-sign-in/provider';

import type { UsageRefusal } from './responses.types.ts';

/** Recognise OpenAI's reply that a usage or rate limit was reached. */
export const limited = 429;

/** Recognise OpenAI's reply that the service cannot answer now. */
export const unavailable = 503;

const planLimit = 'subscription_sharing_usage_limit_exceeded';

const planUnavailable = 'subscription_sharing_usage_unavailable';

/** Use the reasons that the browser already knows how to explain. */
export const refusalReason = chatGptPlanRefusalSchema.shape.reason.enum;

const usageError = z.object({ error: z.object({ code: z.string() }) });

/** Read only the error code. A missing or unreadable body cannot confirm a usage limit. */
export async function usageErrorCode(response: Response)
{
  if (!response.body)
    return undefined;
  try {
    const checkLimit = usageError.safeParse.bind(usageError);
    const parsed = await readResponse(response, checkLimit);
    return parsed.data?.error.code;
  } catch (error) {
    reportFailure('reply', error);
    return undefined;
  }
}

/** A confirmed limit can apply to this app alone. Offer the member the trusted usage page. */
export function usageRefusal(status: typeof limited | typeof unavailable,
  code: string | undefined): UsageRefusal
{
  if (status === limited) {
    if (code === planLimit) {
      return { status: refusalReason.usage_limit, manageUsageUrl };
    }
    return { status: refusalReason.rate_limited };
  }
  if (code === planUnavailable)
    return { status: refusalReason.usage_unavailable };
  return { status: refusalReason.uncertain };
}
