/** @file Choose Codex instructions, settings and process environments for an admitted turn. */

import { AssistantKind } from '@opencrane/events-agents/kinds';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { sessionConfiguration } from '@opencrane/events/session-configuration';
import type { Turn } from '../turns/input/turn-frame.types.ts';
import { briefTemplate, defaultSoulFile } from './assistant-brief.ts';

/** Keep the local stub when the Computer starts without a configured model. */
export const fallbackModel = 'stub-model';

const sessionPlaceholder = '<session-id>';
const noPersonality = 'none';

const InstructionTemplate = {
  /** Supply the personal assistant's instructions for an ordinary chat. */
  Personal: 'agent-personal',
  /** Keep a group conversation within the agreed shared context. */
  Shared: 'agent-shared',
  /** Give an unattended routine only its approved input. */
  Routine: 'agent-routine',
  /** Explain how to use the Computer workspace and local tools. */
  Tools: 'environment-tools',
  /** Keep local files and tools out of an isolated turn. */
  Private: 'environment-private',
} as const;

/** Turn details that determine which session settings may be used. */
export type ComputerSessionFacts = {
  /** Conversation that owns the session. */
  conversationId?: string | undefined;
  /** Requested mode for ordinary or restricted execution. */
  executionMode?: Turn['executionMode'] | undefined;
  /** Sharing rules that limit which private features are available. */
  sharingClass?: Turn['sharingClass'] | undefined;
  /** Sender attempt that distinguishes unattended routine preparation. */
  senderAttemptId?: string | undefined;
  /** Kind of assistant that will receive the instructions. */
  assistantKind?: Turn['assistantKind'];
};

/** Derive settings from admitted turn facts. Ignore any supplied configuration. */
export function computerSessionConfiguration(turn: ComputerSessionFacts)
{
  // Keep shared-input refusals even when a frame also carries routine identifiers.
  const routine = turn.senderAttemptId && !turn.sharingClass;
  const conversation = routine ? { routinePreparation: {} } : {};
  const input = { conversation, sharingClass: turn.sharingClass, assistantKind: turn.assistantKind,
    requestedMode: turn.executionMode ?? TurnExecutionMode.MemoryFree,
    memoryEnabled: turn.executionMode === TurnExecutionMode.Restricted };
  return sessionConfiguration(input);
}

/** Keep shared context limits when a turn also carries routine identifiers. */
function agentTemplate(turn: ComputerSessionFacts)
{
  if (turn.sharingClass)
    return InstructionTemplate.Shared;
  if (turn.senderAttemptId)
    return InstructionTemplate.Routine;
  if (turn.assistantKind === AssistantKind.Team)
    return InstructionTemplate.Shared;
  return InstructionTemplate.Personal;
}

/** Keep external tool names out of instructions that Codex can replay after access changes. */
export function computerSessionInstructions(turn: ComputerSessionFacts,
  soulFile = defaultSoulFile)
{
  const configuration = computerSessionConfiguration(turn);
  const variant = agentTemplate(turn);
  const environment = configuration.localTools
    ? InstructionTemplate.Tools
    : InstructionTemplate.Private;
  const environmentTemplate = briefTemplate(environment);
  const environmentInstructions = environmentTemplate.replace('{{conversation}}',
    turn.conversationId ?? sessionPlaceholder);
  const instructions = [briefTemplate(variant), environmentInstructions];
  return { model_instructions_file: soulFile, developer_instructions: instructions.join('\n\n'),
    personality: noPersonality, project_doc_max_bytes: 0 };
}

/** Encode the initial instructions for the Codex settings file. */
function instructionsToml(turn: ComputerSessionFacts)
{
  const configuration = computerSessionInstructions(turn);
  const lines: string[] = [];
  for (const [name, value] of Object.entries(configuration)) {
    lines.push(`${name} = ${JSON.stringify(value)}`);
  }
  return lines.join('\n');
}

/** Run local tools through the computer bridge in the assistant’s workspace. */
export function memoryFreeEnvironments()
{
  return `default = "tools"
include_local = false
[[environments]]
id = "tools"
program = "/usr/bin/env"
args = [
  "-u", "NODE_OPTIONS", "/usr/local/bin/node", "--disable-sigusr1",
  "--experimental-strip-types", "/app/src/entrypoint.ts", "connect",
]
cwd = "/workspace"
`;
}

/** Configure a session with local tools and the authenticated model proxy. */
export function memoryFreeConfig(model: string)
{
  const facts = { executionMode: TurnExecutionMode.MemoryFree };
  const configuration = computerSessionConfiguration(facts);
  const instructions = instructionsToml(facts);
  return `model = ${JSON.stringify(model)}
model_provider = "local"
thread_unload_delay_secs = 0
approval_policy = "on-request"
sandbox_mode = "danger-full-access"
web_search = "disabled"
tool_output_token_limit = 2000
${instructions}
[model_providers.local]
name = "local authenticated proxy"
base_url = "http://127.0.0.1:8080/v1"
wire_api = "responses"
env_key = "PROXY_CALLER_TOKEN"
request_max_retries = 0
stream_max_retries = 0
[shell_environment_policy]
inherit = "none"
[features]
mcp_2026_07_28 = true
multi_agent = false
memories = false
apps = false
plugins = false
remote_plugin = false
code_mode_host = ${configuration.localTools}
shell_tool = ${configuration.localTools}
unified_exec = ${configuration.localTools}
shell_snapshot = false
[skills]
include_instructions = false
`;
}

/** Configure a restricted session without local tools or saved command history. */
export function privateConfig(model: string)
{
  const configuration = computerSessionConfiguration({ executionMode: TurnExecutionMode.Restricted });
  return `model = ${JSON.stringify(model)}
model_provider = "local"
thread_unload_delay_secs = 0
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
tool_output_token_limit = 2000
project_doc_max_bytes = 0
[model_providers.local]
name = "local authenticated proxy"
base_url = "http://127.0.0.1:8080/v1"
wire_api = "responses"
env_key = "PROXY_CALLER_TOKEN"
request_max_retries = 0
stream_max_retries = 0
[shell_environment_policy]
inherit = "none"
[history]
persistence = "none"
[skills]
include_instructions = false
[features]
mcp_2026_07_28 = true
multi_agent = false
memories = false
apps = false
plugins = false
remote_plugin = false
code_mode_host = ${configuration.localTools}
shell_tool = ${configuration.localTools}
unified_exec = ${configuration.localTools}
shell_snapshot = false
`;
}

/** Exclude the local computer from restricted sessions. */
export function privateEnvironments()
{
  return 'include_local = false\n';
}
