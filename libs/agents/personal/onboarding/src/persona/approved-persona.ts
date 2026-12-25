import type { OnboardingOptions, ReadApprovedPersona } from '../options.ts';
import { creationEvent } from '@opencrane/conversations/private-session';
import { requireTurnMember } from '@opencrane/conversations/turn-authority';
import { decryptPersona, personaEvent, surveyHistory } from '../survey/history.ts';
import { checkedPersona } from './persona.ts';
import { sessionAssistantSchema } from '@opencrane/events-agents';

export type PersonaOptions = Pick<OnboardingOptions, 'store' | 'silo' | 'keys'>;

/** Provide a reader that limits approved personas to the member’s own assistant. */
export function approvedPersonaReader(options: PersonaOptions) {
  /** Check membership before and after loading the approved revision to catch removal. */
  async function read(memberId: string, assistantId: string): Promise<string | undefined> {
    const created = await creationEvent(options.store, options.silo,
      `assistant-${assistantId}`, 'assistant.created');
    const assistant = sessionAssistantSchema.parse(created.data);
    if (assistant.kind !== 'personal' || assistant.ownerId !== memberId) {
      return undefined;
    }
    // Read onboarding history before the short turn-start access checks begin.
    const history = await surveyHistory(options, memberId);
    /** Match the approved event ID so a later edit cannot replace the chosen text. */
    function isApproved(reference: typeof history.revisions[number]) {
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

export type AssistantIdentityRequest = {
  requesterId: string;
  assistantId: string;
  executionMode: 'restricted' | 'memory_free';
  sharingClass?: 'shared_only';
};

/** Include an approved persona only for the member’s personal assistant. */
/** Keep the member’s persona out of shared assistants and shared-only turns. */
export async function assistantTurnIdentity(read: ReadApprovedPersona | undefined,
  turn: AssistantIdentityRequest, kind: string) {
  let approvedPersona: string | undefined;
  if (kind === 'personal' && turn.sharingClass !== 'shared_only') {
    approvedPersona = await read?.(turn.requesterId, turn.assistantId);
  }
  return { assistantKind: kind, approvedPersona };
}
