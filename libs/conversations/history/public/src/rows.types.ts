/** @file Describe the services needed to load a page of conversation history. */
import type { ParticipationOptions } from '@opencrane/people-groups/options';

/** Ask Server about the local dispatcher only when showing an assistant session. */
export interface HistoryOptions extends ParticipationOptions
{
  /** Report whether the local dispatcher can start work. When absent, it is assumed ready. */
  dispatcherReady?: () => Promise<boolean>;
}
