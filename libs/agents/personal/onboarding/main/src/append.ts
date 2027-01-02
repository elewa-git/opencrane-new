/** @file Confirm one personal change against its original command before returning a receipt. */
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { logCauseSchema } from '@opencrane/observability-sanitisation';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

import { savedCommand, surveyHistory, type surveyReceipt } from './history.ts';
import type { OnboardingWrite } from './options.types.ts';
import { SurveyConflict, SurveyUnknown } from './refusals.ts';

type Saved = NonNullable<Awaited<ReturnType<typeof savedCommand>>>;
type ReceiptFields = Omit<ReturnType<typeof surveyReceipt>, 'status'>;

/**
 * Append against the position the member saw, using the original access deadline.
 * Another device can reuse a command id. Require the caller to recheck access and
 * compare the saved fields before confirming the result, even after a successful write.
 */
export async function appendOnboarding<Receipt extends ReceiptFields>(
  options: ParticipationOptions,
  memberId: string,
  commandId: string,
  command: OnboardingWrite,
  confirm: (saved: Saved) => Promise<Receipt>,
): Promise<Receipt>
{
  try {
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Conflict || result.status === AppendStatus.Rejected)
      throw new SurveyConflict();
    if (result.status !== AppendStatus.Appended)
      throw new SurveyUnknown();

    const updated = await surveyHistory(options, memberId);
    const saved = await savedCommand(options, memberId, commandId, updated);
    if (!saved || saved.row.sequence !== result.sequence)
      throw new SurveyUnknown();
    return await confirm(saved);
  } catch (error) {
    if (error instanceof Error &&
        (error instanceof SurveyConflict || isAuthorityChanged(error) || isChatRefused(error)))
      throw error;
    const cause = logCauseSchema.parse(error);
    throw new SurveyUnknown(undefined, { cause });
  }
}
