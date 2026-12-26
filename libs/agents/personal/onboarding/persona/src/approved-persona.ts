/** @file Supply instructions only to the personal assistant whose member approved them. */
import type { OnboardingOptions, ReadApprovedPersona } from '@opencrane/agents-personal-onboarding/options';
import { creationEvent } from '@opencrane/conversations/private-session';
import { requireTurnMember } from '@opencrane/conversations/turn-authority';
import { decryptPersona, personaEvent, surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import { checkedPersona } from './persona.ts';
import { sessionAssistantSchema } from '@opencrane/events-agents';

/** Limit the persona reader to the member’s silo, saved events and keys. */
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

/** Identify the turn and its participants before looking up personal instructions. */
export type AssistantIdentityRequest = {
  /** Identify the member who owns the personal assistant. */
  requesterId: string;
  /** Match the requested assistant against the member’s saved assignment. */
  assistantId: string;
  /** Carry the restrictions selected for this turn independently of persona approval. */
  executionMode: 'restricted' | 'memory_free';
  /** Exclude private instructions when the turn is limited to shared information. */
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
