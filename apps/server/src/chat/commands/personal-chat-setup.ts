/** @file Check personal chat readiness before returning the member’s chat context. */
import type { FastifyBaseLogger } from 'fastify';
import { memberAuthorisation } from '@opencrane/authz/members';
import { chatModel, modelAccess, payerChoices } from '@opencrane/conversations/personal-chat';
import type { ChatContext } from '@opencrane/protocol/chat';
import { surveyHistory } from '@opencrane/agents-personal-onboarding/survey/history';
import { admissionChoice } from '@opencrane/agents-personal-onboarding/welcome/welcome';
import type { ChatOptions } from '../options.ts';
import type { Setup, ModelUse } from '@opencrane/conversations/personal-chat/types';

type SetupOptions = Pick<ChatOptions, 'store' | 'silo' | 'managedOnly' | 'readOnly' | 'planVerification'>;

/** Check welcome and both model grants before looking up a private payment option. */
export async function personalChatSetup(options: SetupOptions, context: ChatContext,
  use: ModelUse): Promise<Setup> {
  if (options.readOnly) return { personalChatIssue: 'read_only' };
  const { memberId, assistantId } = context;
  const deadline = performance.now() + 10_000;
  if (!assistantId && await admissionChoice(options, memberId, deadline) === 'none') {
    return { personalChatIssue: 'unassigned' };
  }
  const model = assistantId ? await chatModel(options, assistantId, deadline) : undefined;
  if (assistantId && !model) return { personalChatIssue: 'provider' };
  const history = await surveyHistory(options, memberId);
  if (!history.welcome?.completion) return { personalChatIssue: 'welcome' };
  if (!assistantId || !model) return {};
  const access = await modelAccess(use, memberId, assistantId, model);
  if (access.issue) return { personalChatIssue: access.issue };
  return payerChoices(options, memberId, assistantId, access, deadline);
}

/** Keep other chats usable when the personal readiness check cannot complete. */
export async function withPersonalSetup(options: ChatOptions, context: ChatContext,
  logger: FastifyBaseLogger): Promise<ChatContext> {
  try {
    const auth = memberAuthorisation(options.binding);
    const setup = await personalChatSetup(options, context, auth.use.bind(auth));
    return { ...context, ...setup };
  } catch (err) {
    // A failed setup read must leave saved conversations and colleague chats usable.
    logger.warn({ err }, 'Could not check personal chat setup');
    return { ...context, personalChatIssue: 'unavailable' };
  }
}
