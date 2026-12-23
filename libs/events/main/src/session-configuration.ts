export type SessionConfigurationInput = {
  conversation: {
    contextKind?: 'shared_child' | undefined;
    routinePreparation?: unknown;
    payingGroupId?: string | undefined;
  };
  assistantKind?: string | undefined;
  assistantPayingGroupId?: string | undefined;
  sharingClass?: 'shared_only' | undefined;
  requestedMode?: unknown;
  memoryEnabled: boolean;
};

export type SessionConfiguration = {
  kind: 'personal' | 'team_private' | 'shared_child' | 'routine';
  payer: 'installation_default' | 'assistant_group' | 'root_allowance';
  payerMatchesAssistant: boolean;
  assistantPayerRequired: boolean;
  executionMode: 'restricted' | 'memory_free';
  process: 'persistent_thread' | 'fresh_isolated';
  context: 'thread' | 'own_exchanges' | 'shared_exchanges' | 'routine_input';
  tools: 'none' | 'memory_only' | 'reviewed_mcp';
  credentials: { personal: boolean; company: 'never' | 'routine_ask' };
  memory: 'none' | 'personal';
  uploads: boolean;
  attachments: boolean;
  localTools: boolean;
  sharingClass: 'shared_only' | undefined;
};

export function sessionConfiguration(input: SessionConfigurationInput): SessionConfiguration {
  const kind = sessionKind(input);
  const executionMode = sessionExecutionMode(input, kind);
  const restricted = executionMode === 'restricted';
  const personal = input.assistantKind === 'personal' && kind === 'personal';
  // Keep personal Memory chats on the member's ordinary computer, with its tools and files.
  // Isolate other restricted work so it cannot retain personal output there.
  const isolated = restricted && !personal;
  const tools = sessionTools(kind, personal);
  const credentials: SessionConfiguration['credentials'] = {
    personal,
    company: kind === 'routine' ? 'routine_ask' : 'never',
  };
  return {
    kind,
    payer: sessionPayer(kind),
    assistantPayerRequired: input.assistantKind === 'team',
    payerMatchesAssistant: Boolean(input.assistantPayingGroupId)
      && input.conversation.payingGroupId === input.assistantPayingGroupId,
    executionMode,
    process: isolated ? 'fresh_isolated' : 'persistent_thread',
    context: sessionContext(kind, isolated),
    tools,
    credentials,
    memory: personal && restricted ? 'personal' : 'none',
    uploads: input.assistantKind !== 'team',
    attachments: !isolated,
    localTools: !isolated,
    sharingClass: kind === 'shared_child' ? 'shared_only' : undefined,
  };
}

function sessionKind(input: SessionConfigurationInput): SessionConfiguration['kind'] {
  if (input.conversation.routinePreparation !== undefined) {
    return 'routine';
  }
  if (input.conversation.contextKind === 'shared_child' || input.sharingClass === 'shared_only') {
    return 'shared_child';
  }
  if (input.assistantKind === 'team') {
    return 'team_private';
  }
  return 'personal';
}

function sessionExecutionMode(input: SessionConfigurationInput,
  kind: SessionConfiguration['kind']): SessionConfiguration['executionMode'] {
  if (input.requestedMode === 'memory_free') {
    return 'memory_free';
  }
  if (kind !== 'personal' || input.memoryEnabled) {
    return 'restricted';
  }
  return 'memory_free';
}

function sessionPayer(kind: SessionConfiguration['kind']): SessionConfiguration['payer'] {
  if (kind === 'routine' || kind === 'shared_child') {
    return 'root_allowance';
  }
  if (kind === 'team_private') {
    return 'assistant_group';
  }
  return 'installation_default';
}

function sessionContext(kind: SessionConfiguration['kind'],
  restricted: boolean): SessionConfiguration['context'] {
  if (kind === 'routine') {
    return 'routine_input';
  }
  if (kind === 'shared_child') {
    return 'shared_exchanges';
  }
  if (restricted) {
    return 'own_exchanges';
  }
  return 'thread';
}

function sessionTools(kind: SessionConfiguration['kind'],
  personal: boolean): SessionConfiguration['tools'] {
  if (kind === 'routine') {
    return 'reviewed_mcp';
  }
  if (!personal) {
    return 'none';
  }
  return 'reviewed_mcp';
}
