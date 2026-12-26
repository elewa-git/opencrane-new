/** @file Keep the claims and saved turn fields needed to verify an assistant’s changes. */
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import type { Evidence } from './admission.types.ts';

/** Match the claims in the signed request to the turn saved by Recall. */
export type RequestedTurn = Pick<MemoryContext,
  'requester' | 'assistant' | 'computer' | 'generation' | 'conversation' | 'turn' | 'thread' |
  'scopes' | 'operation'>;

/** Use the turn identity recorded when the facts were loaded. */
export type SavedTurn = Pick<NonNullable<Evidence['saved']>,
  'requesterId' | 'assistantId' | 'computerId' | 'generation' | 'conversationId' | 'turnId' |
  'threadId'>;

type LoadedFacts = Pick<NonNullable<Evidence['chat']['memoryContext']>, 'status' | 'references'>;

/** Check the saved turn against the facts still loaded in the conversation. */
export type TurnEvidence = {
  /** Refuse a request if the turn has no saved record. */
  saved: SavedTurn | undefined;
  /** Check that the conversation still has the requested facts. */
  chat: {
    /** Compare the request with the facts that were available for this turn. */
    memoryContext: LoadedFacts | undefined;
  };
};
