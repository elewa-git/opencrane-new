/** @file Keep the Gateway child and both delivery passes on one usage file and read position. */

import { ingestUsage } from '@opencrane/models-gateway-runtime';
import type { GatewayUsageReporter } from '@opencrane/models-gateway-runtime/types';

/** Keep the exact filename used by the installed child and its recovery checks. */
const usageName = 'usage.jsonl';

/** Bind the reporter once. A replacement process replays the same file from its first line. */
export function gatewayUsageReader(directory: string, reporter: GatewayUsageReporter)
{
  const file = directory + '/' + usageName;
  const cursor = { offset: 0 };

  /** Keep a partial line or an unconfirmed record for the next poll. */
  function poll()
  {
    return ingestUsage(reporter, file, cursor);
  }

  /** After the child stops, account for every remaining byte or fail shutdown. */
  function finish()
  {
    return ingestUsage(reporter, file, cursor, true);
  }

  return { file, poll, finish };
}
