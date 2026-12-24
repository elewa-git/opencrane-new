/** @file Read changes of control recorded before the desktop lease included proof. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';

/** Read earlier changes of control that identify the member who took over. */
export const takeoverStartedDataSchema = z
  .object({ assistantId: id, computerId: id, requestedBy: id })
  .strict();

/** Read earlier changes of control that identify the person who ended the takeover. */
export const takeoverEndedDataSchema = z
  .object({ assistantId: id, computerId: id, endedBy: id })
  .strict();
