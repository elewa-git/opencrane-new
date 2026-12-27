import type { ParticipationOptions } from '@opencrane/people-groups/options';

/** Ask Server about the local dispatcher only when showing an assistant session. */
export interface HistoryOptions extends ParticipationOptions
{
  dispatcherReady?: () => Promise<boolean>;
}
