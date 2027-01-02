/** @file Check the exact Memory catalogue before a private session may load tools. */

import { isDeepStrictEqual } from 'node:util';
import {
  MemoryTool, memoryPolicyConnectionId, memoryPolicyServerId,
} from '@opencrane/events-memory-recall/server';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { jsonObject } from '../../json/message.ts';
import type { ToolServer } from '../../turns/input/turn-frame.types.ts';

const operations: readonly string[] = Object.values(MemoryTool);

/** Require a single built-in server with a non-empty, ordered set of allowed Memory tools. */
export function privateCatalogue(tools: ToolServer[], refusal: string): ToolServer
{
  const server = tools[0];
  if (tools.length !== 1 || server?.serverId !== memoryPolicyServerId
    || server.connectionId !== memoryPolicyConnectionId)
    throw new Error(refusal);

  const count = server.definitions.length;
  if (count < 1 || count > operations.length || Object.keys(server.modes).length !== count)
    throw new Error(refusal);

  let previous = -1;
  for (const encoded of server.definitions) {
    const definition = jsonObject(JSON.parse(encoded));
    const name = definition['name'];
    if (typeof name !== 'string')
      throw new Error(refusal);
    const position = operations.indexOf(name);
    if (position <= previous || server.modes[name] !== ToolMode.Allow)
      throw new Error(refusal);
    previous = position;
  }
  return server;
}

/** Check every field and the order of the named permissions sent by Server. */
export function samePrivateTools(actual: ToolServer[], expected: ToolServer[]): boolean
{
  const offered = actual[0];
  const reviewed = expected[0];
  if (!offered || !reviewed || !isDeepStrictEqual(actual, expected))
    return false;
  const offeredNames = Object.keys(offered.modes);
  const reviewedNames = Object.keys(reviewed.modes);
  return isDeepStrictEqual(offeredNames, reviewedNames);
}
