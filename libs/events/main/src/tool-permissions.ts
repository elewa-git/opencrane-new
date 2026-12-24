/** @file Check personal tool choices and combine each choice with the administrator's policy. */
import { z } from 'zod';

import {
  ToolMode,
  toolChoiceNameSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';

import { recordIdSchema } from '@opencrane/events-fields/ids';

type AccessMode = z.infer<typeof toolModeSchema>;
const integer = z.int();

/** Require a command id and the last saved position when a member changes a tool choice. */
export const personalToolChoiceSchema = z.strictObject({
  toolName: toolChoiceNameSchema,
  mode: toolModeSchema,
  expectedSequence: integer.nonnegative(),
  commandId: z.uuid(),
});

const savedChoiceSchema = personalToolChoiceSchema.omit({ commandId: true });

/** Bind the saved choice to the member and tool server. The event carries the command id. */
export const personalToolChoiceDataSchema = savedChoiceSchema.extend({
  memberId: recordIdSchema,
  serverId: recordIdSchema,
});

/** Apply the stricter choice, using the administrator's rule alone until the member chooses. */
export function effectiveToolMode(
  adminMode: AccessMode,
  personalMode?: AccessMode | null,
): AccessMode
{
  if (adminMode === ToolMode.Block || personalMode === ToolMode.Block) {
    return ToolMode.Block;
  }
  if (adminMode === ToolMode.Ask || personalMode === ToolMode.Ask) {
    return ToolMode.Ask;
  }
  return ToolMode.Allow;
}
