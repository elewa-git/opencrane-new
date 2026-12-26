import type { MemoryContext } from '@opencrane/memory/tool-context';
import type { Evidence } from './admission.types.ts';

/** Match the claims in the signed request to the turn saved by Recall. */
export type RequestedTurn = Pick<MemoryContext,
  'requester' | 'assistant' | 'computer' | 'generation' | 'conversation' | 'turn' | 'thread' |
  'scopes' | 'operation'>;

export type SavedTurn = Pick<NonNullable<Evidence['saved']>,
  'requesterId' | 'assistantId' | 'computerId' | 'generation' | 'conversationId' | 'turnId' |
  'threadId'>;

type LoadedFacts = Pick<NonNullable<Evidence['chat']['memoryContext']>, 'status' | 'references'>;

export type TurnEvidence = {
  saved: SavedTurn | undefined;
  chat: { memoryContext: LoadedFacts | undefined };
};
