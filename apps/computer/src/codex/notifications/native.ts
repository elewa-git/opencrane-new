/** @file Name requests that Codex sends to the Computer for approval or member input. */

/** Choose the matching reply and the report that can be shared with Server. */
export const CodexNativeRequest = {
  /** Ask before executing a local command. */
  CommandApproval: 'item/commandExecution/requestApproval',
  /** Ask before editing a local file. */
  FileChange: 'item/fileChange/requestApproval',
  /** Request extra operating system permissions. */
  Permissions: 'item/permissions/requestApproval',
  /** Ask a member for additional input. */
  UserInput: 'item/tool/requestUserInput',
  /** Ask for consent to call an MCP tool. */
  Consent: 'mcpServer/elicitation/request',
} as const;

/** Only this combination identifies the consent prompt for an approved Memory call. */
export const CodexToolConsent = {
  /** Require an inline form so the caller cannot redirect the member. */
  Form: 'form',
  /** Match the approval marker that Codex attaches to an MCP tool call. */
  ToolCall: 'mcp_tool_call',
} as const;
