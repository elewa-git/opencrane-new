/** @file Check personal tool choices and combine each choice with the administrator's policy. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import {
  ToolMode,
  toolChoiceNameSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';

/** Name the change recorded when a member chooses how a tool may run. */
export const ToolPermissionEventType = {
  /** Keep the reviewed mode with the member, server and tool it applies to. */
  ModeSet: 'permission.tool_mode_set',
} as const;

type AccessMode = z.infer<typeof toolModeSchema>;
const integer = z.int();

/** Require the tool, mode and last saved position in both the command and the recorded choice. */
export const personalToolChoiceFieldsSchema = z.strictObject({
  toolName: toolChoiceNameSchema,
  mode: toolModeSchema,
  expectedSequence: integer.nonnegative(),
});

/** Bind the saved choice to the member and tool server. The event carries the command id. */
export const personalToolChoiceDataSchema = personalToolChoiceFieldsSchema.extend({
  memberId: recordIdSchema,
  serverId: recordIdSchema,
});

/** Apply the stricter choice, using the administrator's rule alone until the member chooses. */
export function effectiveToolMode(
  adminMode: AccessMode,
  personalMode?: AccessMode | null,
): AccessMode
{
  if (adminMode === ToolMode.Block || personalMode === ToolMode.Block)
  {
    return ToolMode.Block;
  }
  if (adminMode === ToolMode.Ask || personalMode === ToolMode.Ask)
  {
    return ToolMode.Ask;
  }
  return ToolMode.Allow;
}
