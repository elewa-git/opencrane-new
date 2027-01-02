/** @file Check the personal tool and selected account before the turn's final access check. */
import type { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { parseMcpCall } from '@opencrane/protocol-tools-requests/call';
import {
  assistantMayUsePersonalKey, readPersonalKeyAssistant,
} from '@opencrane/tools-credentials-consent';
import {
  foldConnection, profileSubject as personalProfileSubject,
} from '@opencrane/tools-credentials-history/personal';
import { connectionAccount } from '@opencrane/tools-credentials-profiles/account';
import {
  personalUnavailable, selectedPersonalAccount,
} from '@opencrane/tools-credentials-selection/personal';
import type {
  PersonalToolContext, SelectedProfile,
} from '@opencrane/tools-credentials-selection/types';
import { readToolPolicy, toolPolicyFromRows } from '@opencrane/tools-review/choices';

import { type legacyTurnSchema, toolPermissionTarget } from '@opencrane/models-decisions-turn-claims/token';
import { ConnectionSelectionStatus } from '@opencrane/tools-credentials-choice/status';
import { readConnectionSelection } from '@opencrane/tools-credentials-choice';
import type { PersonalCallRequest, PersonalToolRequest }
  from '@opencrane/tools-credentials-personal-preparation/types';

/** Limit each history check before the separate, shorter access check. */
const personalHistoryWindowMs = 10_000;

/** Match the selected revision and consent to the tool without reading a personal credential. */
export async function personalToolContext(store: EventStore, binding: Binding,
  requesterId: string, serverId: string,
  request: PersonalToolRequest): Promise<PersonalToolContext>
{
  const { assistantId, toolName, loadConfiguration, boundSelection } = request;
  const readOptions = { loadConfiguration, toolName };
  const selected = await readConnectionSelection(store, binding, requesterId, serverId, readOptions);
  if (selected.status !== ConnectionSelectionStatus.Verified ||
      selected.profileId !== boundSelection.profileId ||
      selected.sequence !== boundSelection.selectionRevision) {
    throw new Error(personalUnavailable);
  }
  const deadline = performance.now() + personalHistoryWindowMs;
  const assistantRows = await readPersonalKeyAssistant(store, binding.silo, assistantId, deadline);
  const consent = { ...selected, userId: requesterId };
  if (!assistantMayUsePersonalKey(consent, assistantId, assistantRows)) {
    throw new Error(personalUnavailable);
  }
  const selectedProfile = { userId: requesterId, serverId, profile: selected.profileId };
  const profileSubject = personalProfileSubject(selectedProfile);
  const profileRows = await history(store, profileSubject, binding.silo, deadline);
  const profile = foldConnection(profileRows);
  const serverRows = request.serverRows ?? await readServerRows(
    store, binding.silo, serverId, deadline);
  const policy = toolPolicyFromRows(serverRows);
  const saved = profile.data;
  if (!saved || profile.sequence !== selected.profileRevision ||
      saved.activation.generation !== selected.generation ||
      policy.accountMode !== ToolAccountMode.Personal || !policy.published) {
    throw new Error(personalUnavailable);
  }
  const choice: SelectedProfile = { action: ProfileAction.Select, userId: requesterId, serverId,
    connectionId: saved.activation.connectionId, profileId: selected.profileId,
    profileRevision: selected.profileRevision, expectedSequence: selected.sequence };
  const oauth = await selectedPersonalAccount(profileRows, serverRows, choice,
    loadConfiguration, toolName);
  if (!oauth || oauth.generation !== selected.generation ||
      Date.now() >= oauth.expiresAt) {
    throw new Error(personalUnavailable);
  }
  const account = connectionAccount(saved.activation);
  if (!account) {
    throw new Error(personalUnavailable);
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

/** Share the same server history for the account check and the published policy. */
async function readServerRows(store: EventStore, silo: string, serverId: string, deadline: number)
{
  return history(store, `mcp-${serverId}`, silo, deadline);
}

/** Prepare personal account history before the decision's short access check starts. */
export async function preparePersonalCall(store: EventStore, binding: Binding,
  turn: z.infer<typeof legacyTurnSchema>, request: PersonalCallRequest)
{
  const { serverId } = toolPermissionTarget(request.url);
  const deadline = performance.now() + personalHistoryWindowMs;
  const policy = await readToolPolicy(store, binding.silo, serverId, deadline);
  if (policy.accountMode !== ToolAccountMode.Personal) {
    return undefined;
  }
  const rows = await readServerRows(store, binding.silo, serverId, deadline);
  const credentials = request.credentials;
  if (!credentials) {
    throw new Error(personalUnavailable);
  }
  const parsed = parseMcpCall(request.body);
  /** Use only the account choice signed into this turn for the requested server. */
  function matchesServer(selection: NonNullable<typeof turn.personalSelections>[number])
  {
    return selection.serverId === serverId;
  }
  const boundSelection = turn.personalSelections?.find(matchesServer);
  if (!boundSelection) {
    throw new Error(personalUnavailable);
  }
  await credentials.preparePersonalOAuth?.(turn.requester, serverId);
  const personalRequest = { assistantId: request.assistantId, toolName: parsed.call.params.name,
    loadConfiguration: credentials.loadConfiguration, boundSelection, serverRows: rows };
  return personalToolContext(store, binding, turn.requester, serverId, personalRequest);
}
