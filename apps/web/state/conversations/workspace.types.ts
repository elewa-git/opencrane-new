import type { ChatSession } from './chat-session';
import type { ToolActivityRecord } from './chat-state.types';
import type { ReadState } from './read-state.types';

/** Keep the current conversation available while its saved details load. */
export type ActivitySession = Pick<ChatSession, 'selected' | 'denied' | 'turns' | 'refresh'>;

/** A selected request always has a saved summary, even during its first check. */
export type NativeDetailState =
  | typeof ReadState.Ready
  | typeof ReadState.Loading
  | typeof ReadState.Failed;

/** Identify one opening of a drawer, even if the same record is opened twice. */
export interface ToolDetails
{
  record: ToolActivityRecord;
}
