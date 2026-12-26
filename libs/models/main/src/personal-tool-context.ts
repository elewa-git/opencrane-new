import type { PersonalCredentialDispatch } from './personal-mcp-dispatch.ts';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import type { z } from 'zod';
import type { legacyTurnSchema } from './admission/decision-turn-token.ts';
import { parseMcpCall } from '@opencrane/protocol-tools-requests/call';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { readConnectionSelection } from './connection-selection.ts';
import { selectedPersonalAccount, type PersonalToolContext } from '@opencrane/tools-credentials-selection/personal';
import { assistantMayUsePersonalKey, readPersonalKeyAssistant } from '@opencrane/tools-credentials-consent';
import { connectionAccount } from '@opencrane/tools-credentials-profiles/account';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/oauth';
import { readToolPolicy, toolPolicyFromRows } from '@opencrane/tools-review/choices';

/** Bind one verified choice to the authenticated requester before the short access check. */
export interface PersonalToolRequest {
  assistantId: string;
  toolName: string;
  loadConfiguration: OAuthConfigurationLoader;
  boundSelection: { profileId: string; selectionRevision: number };
  serverRows?: StoredEvent[];
}

export async function personalToolContext(store: EventStore, binding: Binding,
  requesterId: string, serverId: string,
  request: PersonalToolRequest): Promise<PersonalToolContext> {
  const { assistantId, toolName, loadConfiguration, boundSelection } = request;
  const readOptions = { loadConfiguration, toolName };
  const selected = await readConnectionSelection(store, binding, requesterId, serverId, readOptions);
  if (selected.status !== 'verified' ||
      selected.profileId !== boundSelection.profileId ||
      selected.sequence !== boundSelection.selectionRevision) {
    throw new Error('Personal tool unavailable');
  }
  const deadline = performance.now() + 10_000;
  const assistantRows = await readPersonalKeyAssistant(store, binding.silo, assistantId, deadline);
  const consent = { ...selected, userId: requesterId };
  if (!assistantMayUsePersonalKey(consent, assistantId, assistantRows)) {
    throw new Error('Personal tool unavailable');
  }
  const profileSubject = `connection-${requesterId}-${serverId}-${selected.profileId}`;
  const profileRows = await history(store, profileSubject, binding.silo, deadline);
  const profile = foldConnection(profileRows);
  const serverRows = request.serverRows ?? await readServerRows(
    store, binding.silo, serverId, deadline);
  const policy = toolPolicyFromRows(serverRows);
  const saved = profile.data;
  if (!saved || profile.sequence !== selected.profileRevision ||
      saved.activation.generation !== selected.generation ||
      policy.accountMode !== 'personal' || !policy.published) {
    throw new Error('Personal tool unavailable');
  }
  const choice = { action: 'select' as const, userId: requesterId, serverId,
    connectionId: saved.activation.connectionId, profileId: selected.profileId,
    profileRevision: selected.profileRevision, expectedSequence: selected.sequence };
  const oauth = await selectedPersonalAccount(profileRows, serverRows, choice,
    loadConfiguration, toolName);
  if (!oauth || oauth.generation !== selected.generation ||
      Date.now() >= oauth.expiresAt) {
    throw new Error('Personal tool unavailable');
  }
  const account = connectionAccount(saved.activation);
  if (!account) {
    throw new Error('Personal tool unavailable');
  }
  return {
    requesterId, serverId, connectionId: saved.activation.connectionId,
    profileId: selected.profileId, profileRevision: selected.profileRevision,
    selectionRevision: selected.sequence, generation: selected.generation,
    policyRevision: policy.policyRevision, accountDigest: digest(account),
    scopeDigest: digest(account.scopes), accountLabel: account.subject,
    expiresAt: oauth.expiresAt,
  };
}

async function readServerRows(store: EventStore, silo: string, serverId: string, deadline: number) {
  return history(store, `mcp-${serverId}`, silo, deadline);
}

export interface PersonalCallRequest {
  credentials: PersonalCredentialDispatch | undefined;
  assistantId: string;
  url: string | undefined;
  body: string;
}

/** Prepare personal account history before the decision's short access check starts. */
export async function preparePersonalCall(store: EventStore, binding: Binding,
  turn: z.infer<typeof legacyTurnSchema>, request: PersonalCallRequest) {
  const match = /^\/authorize\/mcp\/([\w-]+)\/([\w-]+)$/u.exec(request.url ?? '');
  if (!match) {
    throw new Error('Unknown MCP route');
  }
  const serverId = match[1]!;
  const deadline = performance.now() + 10_000;
  const policy = await readToolPolicy(store, binding.silo, serverId, deadline);
  if (policy.accountMode !== 'personal') {
    return undefined;
  }
  const rows = await readServerRows(store, binding.silo, serverId, deadline);
  const credentials = request.credentials;
  if (!credentials) {
    throw new Error('Personal tool unavailable');
  }
  const parsed = parseMcpCall(request.body);
  function matchesServer(selection: NonNullable<typeof turn.personalSelections>[number]) {
    return selection.serverId === serverId;
  }
  const boundSelection = turn.personalSelections?.find(matchesServer);
  if (!boundSelection) {
    throw new Error('Personal tool unavailable');
  }
  await credentials.preparePersonalOAuth?.(turn.requester, serverId);
  const personalRequest = { assistantId: request.assistantId, toolName: parsed.call.params.name,
    loadConfiguration: credentials.loadConfiguration, boundSelection, serverRows: rows };
  return personalToolContext(store, binding, turn.requester, serverId, personalRequest);
}
