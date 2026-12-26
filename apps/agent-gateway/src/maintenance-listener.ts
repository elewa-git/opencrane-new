/** @file Accept saved nights only on the private port assigned to the dispatcher. */
import { preparationReceiver } from '@opencrane/memory-preparation/receiver';
import type { PrepareNight } from '@opencrane/memory-preparation/types';

import { startPrivateHttp } from './private-http.ts';

/** Keep a night in progress until Memory finishes checking or recording it. */
export function startMaintenance(prepare: PrepareNight, port: number)
{
  const receive = preparationReceiver(prepare);
  return startPrivateHttp(port, receive);
}
