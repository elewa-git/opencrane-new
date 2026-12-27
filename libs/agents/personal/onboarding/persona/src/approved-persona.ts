/** @file Supply instructions only to the personal assistant whose member approved them. */
import type { ReadApprovedPersona } from '@opencrane/agents-personal-onboarding/options';
import { creationEvent } from '@opencrane/conversations-sessions-access/private';
import { requireTurnMember } from '@opencrane/conversations-admission-authority';
import { decryptPersona, personaEvent, surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import type { AssistantIdentityRequest, PersonaOptions } from './approved-persona.types.ts';
import { checkedPersona } from './persona.ts';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { sharedOnly } from '@opencrane/events-conversations-turns/fields';
import { AssistantEventType, sessionAssistantSchema } from '@opencrane/events-agents';

/** Provide a reader that limits approved personas to the member’s own assistant. */
export function approvedPersonaReader(options: PersonaOptions)
{
  /** Check membership before and after loading the approved revision to catch removal. */
  async function read(memberId: string, assistantId: string): Promise<string | undefined>
  {
    const created = await creationEvent(options.store, options.silo,
      `assistant-${assistantId}`, AssistantEventType.Created);
    const assistant = sessionAssistantSchema.parse(created.data);
    if (assistant.kind !== AssistantKind.Personal || assistant.ownerId !== memberId) {
      return undefined;
    }
    // Read onboarding history before the short turn-start access checks begin.
    const history = await surveyHistory(options, memberId);
    /** Match the approved event ID so a later edit cannot replace the chosen text. */
    function isApproved(reference: typeof history.revisions[number])
    {
      return reference.eventId === history.approval?.revisionId;
    }
    const approved = history.revisions.find(isApproved);
    await requireTurnMember(options.store, options.silo, memberId);
    if (!approved) {
      return undefined;
    }
    const row = await personaEvent(options, memberId, approved);
    // Check again so removal during the point read cannot release persona text.
    await requireTurnMember(options.store, options.silo, memberId);
    return checkedPersona(decryptPersona(options, memberId, row.event));
  }
  return read;
}

/** Include an approved persona only for the member’s personal assistant. */
/** Keep the member’s persona out of shared assistants and shared-only turns. */
export async function assistantTurnIdentity(read: ReadApprovedPersona | undefined,
  turn: AssistantIdentityRequest, kind: string)
{
  let approvedPersona: string | undefined;
  if (kind === AssistantKind.Personal && turn.sharingClass !== sharedOnly) {
    approvedPersona = await read?.(turn.requesterId, turn.assistantId);
  }
  return { assistantKind: kind, approvedPersona };
}
