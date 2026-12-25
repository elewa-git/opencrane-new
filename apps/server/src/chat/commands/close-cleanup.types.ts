/** @file Describe the progress and saved evidence needed to finish a closed chat. */
import type { ChatRows } from '@opencrane/conversations/bridge-input/types';
import type { Assistant } from '@opencrane/conversations/closure-history/types';

/** Let the next pass resume with the first input that still needs attention. */
export type CloseCleanupCursor = {
  /** Start at this offset in the posted inputs. */
  index: number;
  /** Keep the chat pending if an earlier input still needs a reply or cancellation. */
  pending: boolean;
};

/** Link a saved conversation to the assistant whose Computer was running its turns. */
interface ChatHistory
{
  /** Identify the stream that holds the posted messages and the close command. */
  conversationId: string;
  /** Check the Computer lifecycle for this assistant. */
  assistantId: string;
  /** Use the saved messages and outcomes read for this pass. */
  rows: ChatRows;
}

/** Tie the chat to the assistant state used to decide whether more work can arrive. */
export interface ClosedChat extends ChatHistory
{
  /** Keep the Computer bindings and the known starts and endings for this assistant. */
  assistant: Assistant;
}

/** Restore a Computer ending that might be missing after a saved report. */
export interface TurnRecovery extends ChatHistory
{
  /** Fall back to this Computer when the original start has no recorded binding. */
  computerId: string;
  /** Add each ending to this set as soon as it is recovered. */
  closed: Set<string>;
  /** Restrict recovery to turns known to have started when supplied. */
  started?: Set<string>;
  /** Prefer the Computer that actually started the turn. */
  turnComputers?: Map<string, string>;
  /** Include turns whose original Computer disappeared. */
  lostTurns?: Set<string>;
  /** Wait for proof that the private process ended before closing its turn. */
  privateStarted?: Set<string>;
}
