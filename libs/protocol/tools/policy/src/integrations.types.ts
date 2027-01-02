/** @file Describe the policy an administrator reads and the change they can request. */
import type { z } from 'zod';

import type { toolPolicySchema } from './integrations.ts';

/** Describe the saved modes and the catalogue an admin can review for one tool server. */
export type ToolPolicy = z.infer<typeof toolPolicySchema>;

/** Request a mode change for one revision of a tool on the reviewed connection. */
export type ToolModeCommand = {
  /** Identify this save so a repeated request can be recognised. */
  commandId: string;
  /** Identify the reviewed connection, or use null when there is none. */
  connectionId: string | null;
  /** Select the tool by its name in the reviewed catalogue. */
  toolName: string;
  /** Keep the choice tied to the version the admin saw. */
  toolRevision: string;
  /** Choose whether to allow, ask about or block calls to this tool. */
  mode: ToolPolicy['tools'][number]['mode'];
  /** Reject the change if the saved policy has advanced since the review. */
  expectedSequence: number;
};
