import type { ParticipationOptions } from '../../participation/options.ts';

/** Ask Server about the local dispatcher only when showing an assistant session. */
export interface HistoryOptions extends ParticipationOptions
{
  dispatcherReady?: () => Promise<boolean>;
}
