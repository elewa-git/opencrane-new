/** @file Name the inputs, process choices and tool settings for one Computer session. */

import type { z } from 'zod';
import type { conversationCreatedDataSchema } from './data.ts';

/** Decide whether the next reply may reuse a live Codex process. */
export const SessionProcess = {
  /** Keep the thread available to handle later messages in this conversation. */
  Persistent: 'persistent_thread',
  /** Start an isolated process and close it after this turn. */
  Isolated: 'fresh_isolated',
} as const;

type Creation = z.infer<typeof conversationCreatedDataSchema>;
type PreparedConversation = Extract<Creation, { routinePreparation?: object | undefined }>;

/** A Computer knows an admitted attempt exists but has no access to the preparation details. */
type ComputerRoutineMarker = Record<string, never>;

/** Accept the saved session fields and the mode under consideration for this turn. */
export type SessionConfigurationInput = {
  conversation: {
    contextKind?: 'shared_child' | undefined;
    routinePreparation?: PreparedConversation['routinePreparation'] | ComputerRoutineMarker;
    payingGroupId?: string | undefined;
  };
  assistantKind?: string | undefined;
  assistantPayingGroupId?: string | undefined;
  sharingClass?: 'shared_only' | undefined;
  requestedMode?: SessionConfiguration['executionMode'] | undefined;
  memoryEnabled: boolean;
};

/** Keep the chosen process, payer and available tools together for the admitted session. */
export type SessionConfiguration = {
  kind: 'personal' | 'team_private' | 'shared_child' | 'routine';
  payer: 'installation_default' | 'assistant_group' | 'root_allowance';
  payerMatchesAssistant: boolean;
  assistantPayerRequired: boolean;
  executionMode: 'restricted' | 'memory_free';
  process: (typeof SessionProcess)[keyof typeof SessionProcess];
  context: 'thread' | 'own_exchanges' | 'shared_exchanges' | 'routine_input';
  tools: 'none' | 'memory_only' | 'reviewed_mcp';
  credentials: { personal: boolean; company: 'never' | 'routine_ask' };
  memory: 'none' | 'personal';
  uploads: boolean;
  attachments: boolean;
  localTools: boolean;
  sharingClass: 'shared_only' | undefined;
};
