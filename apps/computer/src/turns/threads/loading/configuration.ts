/** @file Build the instructions and tool configuration used when a Computer loads a thread. */

import { sha256HexOfJson } from '@opencrane/events-digest';
import { computerSessionInstructions } from '../../../codex/codex-config.ts';
import type { JsonObject } from '../../../json/message.types.ts';
import type { Turn } from '../../input/turn-frame.types.ts';
import type { ThreadLoadDriver } from '../thread-loads.types.ts';

const startupTimeoutSeconds = 10;
const toolTimeoutSeconds = 1200;
const proxyTokenVariable = 'PROXY_CALLER_TOKEN';

/** Build the tool configuration for this catalogue and load key. */
export function threadToolsConfig(tools: Turn['tools'], loadKey: string)
{
  const servers: Record<string, JsonObject> = {};
  for (const server of tools ?? []) {
    servers[server.key] = { url: `http://127.0.0.1:8080/mcp/${loadKey}/${server.key}`,
      bearer_token_env_var: proxyTokenVariable, tool_timeout_sec: toolTimeoutSeconds,
      startup_timeout_sec: startupTimeoutSeconds };
  }
  return { mcp_servers: servers };
}

/** Choose the admitted session instructions for the thread. */
export function threadInstructions(driver: ThreadLoadDriver, input: Turn)
{
  const instructions = driver.instructions?.(input) ?? computerSessionInstructions(input);
  const tools = input.tools ?? [];
  const fingerprint = sha256HexOfJson({ tools, instructions });
  return { instructions, fingerprint };
}

/** Combine approved instructions with the loaded tool configuration. */
export function instructionToolConfig(tools: Turn['tools'], loadKey: string,
  instructions: ReturnType<typeof computerSessionInstructions>)
{
  const toolConfig = threadToolsConfig(tools, loadKey);
  return { ...instructions, ...toolConfig };
}
