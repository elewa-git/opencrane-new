/** @file Describe the policy that a tool call was approved under. */
import type { McpPermitRequest } from '@opencrane/tools-mcp-dispatch/types';

/** The tool, account and saved review that Approver decided on for one call. */
export type Policy = McpPermitRequest['policy'];
