/** @file Choose the process, context and tools available to one admitted session. */

import {
  SessionContext, SessionMemory, SessionProcess,
  type SessionConfiguration, type SessionConfigurationInput,
} from './session-configuration.types.ts';

/** Apply the conversation and assistant settings before launching any work. */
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
    process: isolated ? SessionProcess.Isolated : SessionProcess.Persistent,
    context: sessionContext(kind, isolated),
    tools,
    credentials,
    memory: personal && restricted ? SessionMemory.Personal : SessionMemory.None,
    uploads: input.assistantKind !== 'team',
    attachments: !isolated,
    localTools: !isolated,
    sharingClass: kind === 'shared_child' ? 'shared_only' : undefined,
  };
}

/** Decide which kind of session this turn belongs to. */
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

/** Decide whether the turn may use Memory. Shared and routine turns stay restricted. */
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

/** Decide whose budget pays for this kind of session. */
function sessionPayer(kind: SessionConfiguration['kind']): SessionConfiguration['payer'] {
  if (kind === 'routine' || kind === 'shared_child') {
    return 'root_allowance';
  }
  if (kind === 'team_private') {
    return 'assistant_group';
  }
  return 'installation_default';
}

/** Choose which earlier exchanges a restricted, shared or routine turn may receive. */
function sessionContext(kind: SessionConfiguration['kind'],
  restricted: boolean): SessionConfiguration['context'] {
  if (kind === 'routine') {
    return SessionContext.RoutineInput;
  }
  if (kind === 'shared_child') {
    return SessionContext.SharedExchanges;
  }
  if (restricted) {
    return SessionContext.OwnExchanges;
  }
  return SessionContext.Thread;
}

/** Decide whether the turn may use reviewed tools. */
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
