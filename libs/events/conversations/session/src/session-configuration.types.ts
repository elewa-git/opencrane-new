/** @file Name the inputs, process choices and tool settings for one Computer session. */

import type { z } from 'zod';
import type { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';

/** Decide whether the next reply may reuse a live Codex process. */
export const SessionProcess = {
  /** Keep the thread available to handle later messages in this conversation. */
  Persistent: 'persistent_thread',
  /** Start an isolated process and close it after this turn. */
  Isolated: 'fresh_isolated',
} as const;

/** Select the context a session may receive before Codex processes the turn. */
export const SessionContext = {
  /** Use the conversation already held by this process. */
  Thread: 'thread',
  /** Supply only this member's previous exchanges with the assistant. */
  OwnExchanges: 'own_exchanges',
  /** Supply only the conversation material shared with other participants. */
  SharedExchanges: 'shared_exchanges',
  /** Supply the prepared input for a single unattended turn. */
  RoutineInput: 'routine_input',
} as const;

/** Tell the Computer whether the current session may receive the member's Memory. */
export const SessionMemory = {
  /** Do not attach a personal journal or send remembered text to this session. */
  None: 'none',
  /** The session may use personal Memory after its separate access checks pass. */
  Personal: 'personal',
} as const;

type Creation = z.infer<typeof conversationCreatedDataSchema>;
type PreparedConversation = Extract<Creation, { routinePreparation?: object | undefined }>;

/** A Computer knows an admitted attempt exists but has no access to the preparation details. */
type ComputerRoutineMarker = Record<string, never>;

/** Accept the saved session fields and the mode under consideration for this turn. */
export type SessionConfigurationInput = {
  /** Give the saved facts about the chat that decide its type and payer. */
  conversation: {
    /** Mark a side chat that may use only shared material. */
    contextKind?: 'shared_child' | undefined;
    /** Mark a routine's chat. Its presence alone makes the turn an unattended one. */
    routinePreparation?: PreparedConversation['routinePreparation'] | ComputerRoutineMarker;
    /** Name the group that pays for this chat. */
    payingGroupId?: string | undefined;
  };
  /** Tell a personal assistant apart from one that a group shares. */
  assistantKind?: string | undefined;
  /** Name the group that pays for the assistant, to compare with the chat's payer. */
  assistantPayingGroupId?: string | undefined;
  /** Mark a turn that may use only material shared with its participants. */
  sharingClass?: 'shared_only' | undefined;
  /** Ask for a turn without Memory. Any other value leaves the choice to these rules. */
  requestedMode?: SessionConfiguration['executionMode'] | undefined;
  /** Say whether a personal chat uses Memory, which makes its turn restricted. */
  memoryEnabled: boolean;
};

/** Keep the chosen process, payer and available tools together for the admitted session. */
export type SessionConfiguration = {
  /** Name the type of session, which decides most of the other settings. */
  kind: 'personal' | 'team_private' | 'shared_child' | 'routine';
  /** Choose the installation's default payer, the assistant's group or a set allowance. */
  payer: 'installation_default' | 'assistant_group' | 'root_allowance';
  /** Show that the chat and the assistant name the same paying group. */
  payerMatchesAssistant: boolean;
  /** Require the payers to match before a chat with a shared assistant can start. */
  assistantPayerRequired: boolean;
  /** Limit what the turn may reach, or run it without any personal Memory. */
  executionMode: 'restricted' | 'memory_free';
  /** Say whether a later turn may reuse this Codex process. */
  process: (typeof SessionProcess)[keyof typeof SessionProcess];
  /** Say which earlier exchanges the assistant may receive. */
  context: (typeof SessionContext)[keyof typeof SessionContext];
  /** Say which tools the turn may be offered. Each call still needs its own checks. */
  tools: 'none' | 'memory_only' | 'reviewed_mcp';
  /** Say whose accounts the session's tools may use. */
  credentials: {
    /** Allow the member's own accounts, which only their personal chats may use. */
    personal: boolean;
    /** Allow a company account only in a routine, and only after someone is asked. */
    company: 'never' | 'routine_ask';
  };
  /** Say whether the member's Memory may reach this session. */
  memory: typeof SessionMemory[keyof typeof SessionMemory];
  /** Allow files uploaded to the chat to reach the computer. Shared assistants get none. */
  uploads: boolean;
  /** Allow files in the turn's input. A process that closes after its turn gets none. */
  attachments: boolean;
  /** Allow the shell and other tools that run on the computer itself. */
  localTools: boolean;
  /** Mark a session that must keep to material shared with its participants. */
  sharingClass: 'shared_only' | undefined;
};
