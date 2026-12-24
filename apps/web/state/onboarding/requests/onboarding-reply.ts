/** @file Read a setup receipt without logging private answers when decoding fails. */
import type { ZodType } from 'zod';

/** Return only the fields checked for this command. The caller owns recovery if none match. */
export async function readOnboardingReply<Reply, Input>(
  response: Response,
  validator: ZodType<Reply, Input>,
): Promise<Reply | null>
{
  try
  {
    const result = validator.safeParse(await response.json());
    if (!result.success)
      return null;
    return result.data;
  }
  catch (failure)
  {
    // A JSON error message can include the person's private answers.
    const cause = failure instanceof Error ? failure.name : typeof failure;
    console.warn('Could not read onboarding reply', { cause });
    return null;
  }
}
