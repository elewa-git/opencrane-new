/** @file Report tool servers that were left out of a turn. */
import { createLogger } from '@opencrane/observability';

/** Group partial and failed tool offers without logging server or account names. */
export const turnToolLogTag = 'chat.turn_tools';

const logger = createLogger('bridge');

/** Record the number left out without logging tool names or account details. */
export function logOmittedServers(omittedServers: number)
{
  if (omittedServers === 0)
    return;
  const details = { operation: turnToolLogTag, omittedServers };
  logger.info(details, 'Some reviewed tool servers were left out of a turn');
}
