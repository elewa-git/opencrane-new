/**
 * @file
 * Check that a reply asks only for tools that were offered to the model.
 *
 * Agent Gateway still authorises each tool call afterwards.
 */
import { ToolKind } from '@opencrane/models-requests';
import type { LocalCall, ModelRequest } from '@opencrane/models-requests/types';

import type { OfferedTool } from './responses.types.ts';

/** Match only local tools offered to this model. The gateway still authorises every MCP call. */
function offeredCall(request: ModelRequest, call: LocalCall)
{
  const kind = call.type === ToolKind.FunctionCall ? ToolKind.Function : ToolKind.Custom;
  const tools = [...request.tools ?? []];
  if (Array.isArray(request.input)) {
    for (const item of request.input) {
      if (item.type === ToolKind.Additional)
        tools.push(...item.tools);
    }
  }
  /** Require the exact namespace as well as the tool name. */
  function matches(tool: OfferedTool)
  {
    return tool.type === kind && tool.name === call.name;
  }
  for (const tool of tools) {
    if (tool.type === ToolKind.Namespace) {
      if (tool.name === call.namespace && tool.tools.some(matches))
        return true;
    } else if (call.namespace === undefined && matches(tool)) {
      return true;
    }
  }
  return false;
}

/** A model cannot reissue a previous tool id to make an old result authorise a new send. */
export function checkCallIds(request: ModelRequest, calls: LocalCall[])
{
  const used = new Set<string>();
  if (Array.isArray(request.input)) {
    for (const item of request.input) {
      if ('call_id' in item)
        used.add(item.call_id);
    }
  }
  for (const call of calls) {
    if (!offeredCall(request, call))
      throw new Error('Unrecognised personal tool request');
    if (used.has(call.call_id))
      throw new Error('Repeated tool identifier');
    used.add(call.call_id);
  }
}
