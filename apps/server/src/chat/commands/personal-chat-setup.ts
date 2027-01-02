/** @file Check personal chat readiness before returning the member’s chat context. */
import type { FastifyBaseLogger } from 'fastify';

import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import { admissionChoice } from '@opencrane/agents-personal-onboarding-welcome/welcome';
import { memberAuthorisation } from '@opencrane/authz/members';
import { chatModel, modelAccess, payerChoices } from '@opencrane/conversations-sessions-personal';
import type { Setup, ModelUse } from '@opencrane/conversations-sessions-personal/types';
import { PersonalAssistantChoice } from '@opencrane/events-people-membership';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';

import type { ChatOptions } from '../options.ts';

const personalChatIssue = chatContextSchema.shape.personalChatIssue.unwrap();
const setupIssue = personalChatIssue.enum;
const setupTimeoutMs = 10_000;

type SetupOptions = Pick<ChatOptions, 'store' | 'silo' | 'managedOnly' | 'readOnly' | 'planVerification'>;

/** Check welcome and both model grants before looking up a private payment option. */
export async function personalChatSetup(options: SetupOptions, context: ChatContext,
  use: ModelUse): Promise<Setup>
{
  if (options.readOnly)
    return { personalChatIssue: setupIssue.read_only };
  const { memberId, assistantId } = context;
  const deadline = performance.now() + setupTimeoutMs;
  if (!assistantId && await admissionChoice(options, memberId, deadline) === PersonalAssistantChoice.None) {
    return { personalChatIssue: setupIssue.unassigned };
  }
  const model = assistantId ? await chatModel(options, assistantId, deadline) : undefined;
  if (assistantId && !model)
    return { personalChatIssue: setupIssue.provider };
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion)
    return { personalChatIssue: setupIssue.welcome };
  if (!assistantId || !model)
    return {};
  const access = await modelAccess(use, memberId, assistantId, model);
  if (access.issue)
    return { personalChatIssue: access.issue };
  return payerChoices(options, memberId, assistantId, access, deadline);
}

/** Keep other chats usable when the personal readiness check cannot complete. */
export async function withPersonalSetup(options: ChatOptions, context: ChatContext,
  logger: FastifyBaseLogger): Promise<ChatContext>
{
  try {
    const auth = memberAuthorisation(options.binding);
    const useModel = auth.use.bind(auth);
    const setup = await personalChatSetup(options, context, useModel);
    return { ...context, ...setup };
  } catch (cause) {
    // A failed setup read must leave saved conversations and colleague chats usable.
    const err = serviceLogCause.parse(cause);
    const fields = { err };
    logger.warn(fields, 'Could not check personal chat setup');
    return { ...context, personalChatIssue: setupIssue.unavailable };
  }
}
