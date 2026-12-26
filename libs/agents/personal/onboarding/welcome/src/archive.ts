/** @file Record a member’s archive choice against the version of the welcome they completed. */
import { OnboardingEventType } from '@opencrane/events-agents-onboarding/names';
import { serverEvent } from '@opencrane/event-store/server-event';
import { z } from 'zod';
import { parseEventByType } from '@opencrane/events/parse';
import { welcomeArchiveSetDataSchema, welcomeStartedDataSchema } from '@opencrane/events-agents-onboarding';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { isAuthorityChanged } from '@opencrane/authz/checks/authority';
import { chatAccess, isChatRefused, writeChatAccess } from '@opencrane/conversations/access';
import type { ParticipationOptions } from '@opencrane/people/group-options';
import { welcomeArchiveCommandSchema as archiveInput }
  from '@opencrane/protocol-agents-welcome';
import { SurveyConflict, SurveyUnknown } from '@opencrane/agents-personal-onboarding-survey/commands';
import { savedCommand, surveyHistory, surveyReceipt } from '@opencrane/agents-personal-onboarding/history';

type Input = z.infer<typeof archiveInput>;
type History = Awaited<ReturnType<typeof surveyHistory>>;
type Saved = NonNullable<Awaited<ReturnType<typeof savedCommand>>>;

/** Hide the existence of another member’s welcome when checking an archive request. */
export class WelcomeNotFound extends Error {}

/**
 * Require the member's own completed welcome. Refuse a stale archive position
 * when the requested choice would undo the current one.
 */
function checkWelcome(history: History, input: Input) {
  const welcome = history.welcome;
  if (!welcome?.completion || welcome.start.event.id !== input.welcomeId) {
    throw new WelcomeNotFound();
  }
  if (input.expectedArchivePosition !== welcome.archive.position &&
      input.archived !== welcome.archive.archived) throw new SurveyConflict();
}

/**
 * Record the archive choice against the generation saved at welcome start.
 * Pass history that has already been checked for the member's completed welcome.
 */
function archiveEvent(options: ParticipationOptions, memberId: string, input: Input,
  history: History): EventEnvelope {
  const started = welcomeStartedDataSchema.parse(history.welcome?.start.event.data);
  const data = { schemaVersion: 1 as const, memberId, generation: started.generation,
    welcomeId: input.welcomeId, archived: input.archived };
  const event: EventEnvelope = serverEvent({ commandId: input.commandId,
    type: OnboardingEventType.WelcomeArchiveSet,
    silo: options.silo, subject: `personal-${memberId}`,
    principal: { kind: 'human', id: memberId }, data });
  if (!parseEventByType(event).success) throw new z.ZodError([]);
  return event;
}

/**
 * Check current membership and compare the welcome, choice and previous
 * archive position before returning the saved receipt.
 */
async function checkedReceipt(options: ParticipationOptions, memberId: string, input: Input,
  saved: Saved) {
  // Check membership after reading the original event, before returning its result.
  await chatAccess(options, { memberId });
  const data = welcomeArchiveSetDataSchema.safeParse(saved.row.event.data);
  if (saved.row.event.type !== OnboardingEventType.WelcomeArchiveSet || !data.success ||
      data.data.welcomeId !== input.welcomeId || data.data.archived !== input.archived ||
      saved.reference.previousArchivePosition !== input.expectedArchivePosition) {
    throw new SurveyConflict();
  }
  return surveyReceipt(saved.row);
}

/**
 * Save a completed welcome's archive or restore choice with one conditional append.
 * Send the current archive position. Retry a lost reply with the original position,
 * choice and command id to recover the saved receipt.
 */
export async function welcomeArchiveCommand(options: ParticipationOptions, memberId: string,
  body: unknown) {
  const input = archiveInput.parse(body);
  const history = await surveyHistory(options, memberId);
  const previous = await savedCommand(options, memberId, input.commandId, history);
  if (previous) return checkedReceipt(options, memberId, input, previous);
  checkWelcome(history, input);
  const event = archiveEvent(options, memberId, input, history);
  // Load personal history before the short check of access-granting streams.
  const fresh = await writeChatAccess(options, { memberId });
  await fresh();
  try {
    const result = await options.store.append({ event, expectedSequence: history.sequence,
      deadline: fresh.deadline, historyChecked: true });
    if (result.status === 'conflict' || result.status === 'rejected') {
      throw new SurveyConflict();
    }
    if (result.status !== 'appended') throw new SurveyUnknown();
    const updated = await surveyHistory(options, memberId);
    const saved = await savedCommand(options, memberId, input.commandId, updated);
    if (!saved || saved.row.sequence !== result.sequence) throw new SurveyUnknown();
    return await checkedReceipt(options, memberId, input, saved);
  } catch (error) {
    if (error instanceof SurveyConflict || isAuthorityChanged(error) ||
        isChatRefused(error)) throw error;
    throw new SurveyUnknown();
  }
}
