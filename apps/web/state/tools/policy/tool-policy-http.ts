/** @file Send the reviewed tool modes and check the policy confirmed by Server. */

import {
  readSavedToolPolicy,
  toolPolicyReplySchema,
} from '@opencrane/protocol-tools-policy';
import type { ToolModeCommand, ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import { integrationServerUrl } from '../register-address';
import type { PolicyTool, ToolPolicyMode } from './tool-policy.types';

/** Use the selected server ID as one escaped path segment. */
export function policyToolsUrl(serverId: string): string
{
  return `${integrationServerUrl(serverId)}/tools`;
}

/** Bind the requested mode to the current tool and connection. */
export function toolModeCommand(
  tool: PolicyTool,
  policy: ToolPolicy,
  mode: ToolPolicyMode,
): ToolModeCommand
{
  return {
    commandId: crypto.randomUUID(),
    connectionId: policy.connectionId,
    toolName: tool.name,
    toolRevision: tool.revision,
    mode,
    expectedSequence: policy.sequence,
  };
}

/** Send the complete command with the active request’s cancellation signal. */
export function policySaveOptions(
  command: ToolModeCommand, signal?: AbortSignal,
): RequestInit
{
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(command),
    signal: signal ?? null,
  };
}

/** Let the current tool read end when the page closes. */
export function policyReadOptions(signal?: AbortSignal): RequestInit
{
  return { method: 'GET', signal: signal ?? null };
}

/** Require a successful response and a valid saved policy before confirming. */
export async function readSavedPolicy(response: Response): Promise<ToolPolicy>
{
  if (response.status !== 200)
    throw new Error('The save was not confirmed');
  const reply = toolPolicyReplySchema.parse(await response.json());
  return readSavedToolPolicy(reply);
}
