/** @file Recheck saved tool grants and membership before selecting a connection for a turn. */

import { z } from 'zod';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import {
  connectionSelectionCommandSchema as inputSchema,
} from '@opencrane/protocol-tools-personal';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import {
  foldConnectionSelection, selectionSubject,
} from '@opencrane/tools-credentials-history/selection';
import type { Selection } from '@opencrane/tools-credentials-history/types';
import { activeMember, readActiveMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { data } from '@opencrane/events-envelope/fields';
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';
import { savedAssistantConsent } from '@opencrane/tools-credentials-consent';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';

import { connectionPositions } from './connection-positions.ts';
import { companySelectionFacts } from '@opencrane/tools-credentials-company/selection';
import type {
  PersonalKeyReview, PersonalSelectionRead, SelectionDependencies,
} from './connection-selection.types.ts';
import {
  profileMatchesSelection, sameReceipt, requireCurrentSelection, preservedConsent,
} from './saved-selection.logic.ts';
import { savedGrant, savedTeamMembership } from './saved-tool-grants.logic.ts';
import { SelectionConflict, SelectionInputInvalid } from './selection-refusals.logic.ts';
import { ConnectionSelectionStatus, accountStatus } from './selection-status.logic.ts';

/**
 * Work out whether a chosen account could be used and which streams that answer depends on.
 * Callers check those positions again, so a later change makes the answer invalid.
 */
async function facts(store: EventStore, silo: string, selection: Selection,
  loadConfiguration?: OAuthConfigurationLoader, toolName?: string) {
  const deadline = performance.now() + 10_000;
  const serverSubject = `mcp-${selection.serverId}`;
  const rows = await history(store, serverSubject, silo, deadline);
  const server = connectionServer(rows, selection.connectionId);
  const policy = toolPolicyFromRows(rows);
  /** Find out when the server's review ends now. Return null if its policy has changed. */
  async function currentServerExpiry() {
    const currentRows = await history(store, serverSubject, silo, performance.now() + 10_000);
    const currentServer = connectionServer(currentRows, selection.connectionId);
    const currentPolicy = toolPolicyFromRows(currentRows);
    if (!currentServer.available || currentPolicy.policyRevision !== policy.policyRevision) {
      return null;
    }
    return currentServer.expiresAt;
  }
  const control = `connection-control-${selection.userId}-${selection.serverId}`;
  const controlSequence = await store.head(control, deadline);
  const positions = new Map([[serverSubject, server.sequence], [control, controlSequence]]);
  let available = false;
  let oauth: Awaited<ReturnType<typeof selectedPersonalAccount>> = null;
  let expiresAt = server.expiresAt;
  if (selection.action === 'select' && selection.ownerKind !== 'company') {
    const subject = `connection-${selection.userId}-${selection.serverId}-${selection.profileId}`;
    const profileRows = await history(store, subject, silo, deadline);
    const profile = foldConnection(profileRows);
    oauth = await selectedPersonalAccount(profileRows, rows, selection, loadConfiguration, toolName);
    if (oauth) {
      expiresAt = Math.min(expiresAt, oauth.expiresAt);
    }
    positions.set(subject, profile.sequence);
    available = controlSequence === 0 && server.available &&
      (oauth !== null || (toolName === undefined && profileMatchesSelection(profile, selection))) &&
      profile.data?.activation.endpointDigest === server.endpointDigest;
  }
  return { available, positions, connectionId: server.connectionId, expiresAt,
    oauth, currentServerExpiry };
}
/** Read direct and team grant receipts before confirming the connection's access. */
async function grantFacts(store: Pick<EventStore, 'readStream'>, binding: Binding,
  userId: string, serverId: string)
{
  const deadline = performance.now() + 10_000;
  const subject = grantStream('mcp_server', serverId);
  const grants = await history(store, subject, binding.silo, deadline);
  const positions = new Map([[subject, grants.at(-1)?.sequence ?? 0]]);
  const teams = new Set<string>();
  const receipts: StoredEvent[] = [];
  let allowed = savedGrant(grants, serverId, GranteeKind.Member, userId);
  for (const row of grants) {
    const fields = data(row.event);
    const team = fields['granteeKind'] === GranteeKind.Team;
    if (team) {
      const teamId = legacyIdentifierTextSchema.parse(fields['granteeId']);
      teams.add(teamId);
    }
    if (fields['granteeId'] === userId || team || fields['granteeKind'] === undefined) {
      receipts.push(row);
    }
  }
  for (const team of teams) {
    const teamSubject = `team-${team}`;
    const rows = await history(store, teamSubject, binding.silo, deadline);
    positions.set(teamSubject, rows.at(-1)?.sequence ?? 0);
    const membership = savedTeamMembership(rows, userId);
    receipts.push(...membership.receipts);
    if (membership.member && savedGrant(grants, serverId, GranteeKind.Team, team)) {
      allowed = true;
    }
  }
  return { positions, receipts, allowed };
}
/** Check saved grants and projected permissions before confirming access for a write. */
async function access(
  store: Parameters<typeof authorityFence>[0], binding: Binding, userId: string, serverId: string,
  writing: boolean | PersonalKeyReview = false,
)
{
  let grants: Awaited<ReturnType<typeof grantFacts>>;
  try {
    grants = await grantFacts(store, binding, userId, serverId);
  } catch (error) {
    await readActiveMember(store, binding, userId);
    throw error;
  }
  let fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  try {
    if (writing) {
      const watch = connectionPositions(grants.positions, binding.silo, userId, serverId, writing);
      fresh = await authorityFence(store, performance.now(), watch.subjects, Infinity, watch.earlier);
      const options = { requiredRole: 'member' as const, fresh };
      await activeMember(store, binding, userId, options);
      await confirmPositions(store, grants.positions, fresh.deadline);
    } else {
      await readActiveMember(store, binding, userId);
    }
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw error;
    }
    if (!grants.allowed) {
      throw new MemberAccessRefused('Selection access unavailable');
    }
    throw error;
  }
  // Refuse from saved grants before asking projections that may still allow a revoked grant.
  if (!grants.allowed) {
    throw new MemberAccessRefused('Selection access unavailable');
  }
  const auth = memberAuthorisation(binding);
  for (const row of grants.receipts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('Selection access unavailable');
    }
  }
  const permission = await auth.use('person', userId, 'mcp_server', serverId);
  if (permission.status === 'unavailable') {
    throw new Error('Selection access unavailable');
  }
  if (!permission.allowed) {
    throw new MemberAccessRefused('Selection access unavailable');
  }
  return fresh;
}

/** Refuse a selection if a grant or account stream moved before its deadline. */
async function confirmPositions(store: Pick<EventStore, 'head'>, positions: Map<string, number>,
  deadline: number) {
  for (const [subject, sequence] of positions) {
    if (await store.head(subject, deadline) !== sequence) {
      throw new SelectionConflict('Selection conflict');
    }
  }
}

/** Save one choice for the authenticated caller; never accept an owner from the request. */
export async function changeConnectionSelection(store: EventStore, binding: Binding,
  userId: string, raw: unknown, dependencies: SelectionDependencies = {}) {
  try {
    return await saveSelection(store, binding, userId, raw, dependencies);
  } catch (error) {
    if (error instanceof SelectionInputInvalid || error instanceof SelectionConflict ||
        error instanceof MemberAccessRefused) {
      throw error;
    }
    // Keep private dependency failures out of ordinary errors and replies.
    const safeMessages = ['Selection append unconfirmed', 'Selection access unavailable',
      'Wrong silo', 'Authority changed'];
    if (error instanceof Error && safeMessages.includes(error.message)) {
      // eslint-disable-next-line preserve-caught-error -- Keep only the fixed public message.
      throw new Error(error.message);
    }
    // eslint-disable-next-line preserve-caught-error -- Dependency causes may contain credentials.
    throw new Error('Selection unavailable');
  }
}
/**
 * Save the choice once and return its receipt.
 * Access is checked before any earlier failure is reported, so someone without access learns
 * nothing.
 */
async function saveSelection(store: EventStore, binding: Binding, userId: string, raw: unknown,
  dependencies: SelectionDependencies) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success || !id.safeParse(userId).success) {
    throw new SelectionInputInvalid('Selection input invalid');
  }
  const { changeRef, ...input } = parsed.data;
  const subject = selectionSubject(userId, input.serverId);
  const operationId = digest([binding.silo, subject, changeRef]);
  /** Recognise an earlier save of this same request. */
  function matches(row: StoredEvent) {
    return row.event.id === operationId || row.event.commandId === changeRef;
  }
  const loaded = await prepareSelection(store, binding.silo, userId, parsed.data,
    dependencies);
  // Check current access before exposing history errors, even when a saved retry conflicts.
  const fresh = await access(store, binding, userId, input.serverId, true);
  if (!fresh) {
    throw new Error('Selection access unavailable');
  }
  await fresh();
  if (loaded.status === 'failed') {
    throw loaded.failure;
  }
  const { rows, original, checked, selected, event } = loaded;
  if (original) {
    return sameReceipt(original, event);
  }
  if (!checked) {
    throw new Error('Selection unavailable');
  }
  requireCurrentSelection(selected, rows, checked);
  const confirmAuthority = fresh;
  const current = checked;
  /** Repeat every check just before the choice is saved. */
  async function checkAccess() {
    await confirmAuthority();
    if (current.oauth && !await current.oauth.configurationCurrent()) {
      throw new SelectionConflict('Selection conflict');
    }
    await confirmPositions(store, current.positions, confirmAuthority.deadline);
    if (input.action === 'select' && Date.now() >= current.expiresAt) {
      throw new Error('Selection unavailable');
    }
  }
  let deadline = fresh.deadline;
  if (input.action === 'select') {
    deadline = Math.min(deadline, performance.now() + checked.expiresAt - Date.now());
  }
  // Repeat exact checks inside the append; the store binds them to the atomic log position.
  const command = { event, expectedSequence: input.expectedSequence, checkAccess,
    historyChecked: true as const, deadline };
  const result = await store.append(command);
  if (result.status === 'unavailable') {
    throw new Error('Selection append unconfirmed');
  }
  // Read saved identity even for a broker duplicate or a concurrent identical command.
  const savedRows = await history(store, subject, binding.silo, performance.now() + 10_000);
  const saved = savedRows.find(matches);
  if (!saved) {
    throw new SelectionConflict('Selection conflict');
  }
  return sameReceipt(saved, event);
}

/**
 * Load the account and earlier choices before the short access check.
 * Failures are returned, not thrown, so that the caller can check access first.
 */
async function prepareSelection(store: EventStore, silo: string, userId: string,
  command: z.infer<typeof inputSchema>, dependencies: SelectionDependencies) {
  const { loadConfiguration, readCompanyProfile } = dependencies;
  const { changeRef, ...input } = command;
  const payload = { ...input, userId };
  const subject = selectionSubject(userId, input.serverId);
  const operationId = digest([silo, subject, changeRef]);
  /** Recognise an earlier save of this same request. */
  function matches(row: StoredEvent) {
    return row.event.id === operationId || row.event.commandId === changeRef;
  }
  try {
    const rows = await history(store, subject, silo, performance.now() + 10_000);
    const original = rows.find(matches);
    let company;
    let companyBinding;
    if (input.action === 'select' && input.ownerKind === 'company') {
      if (original) {
        const saved = connectionSelectedDataSchema.parse(original.event.data);
        if (saved.action !== 'select' || saved.ownerKind !== 'company') {
          throw new SelectionConflict('Selection conflict');
        }
        companyBinding = { siloId: saved.siloId, generation: saved.generation,
          accountDigest: saved.accountDigest };
      } else {
        company = await companySelectionFacts(store, silo, input,
          loadConfiguration, readCompanyProfile);
        companyBinding = company.binding;
      }
    }
    const consent = preservedConsent(command, rows, original);
    const selected = connectionSelectedDataSchema.parse({ ...payload, ...companyBinding, ...consent });
    const event = serverEvent({ ...envelope(silo, subject, 'connection.selected', selected, operationId),
      commandId: changeRef,
      principal: { kind: 'human' as const, id: userId } });
    let checked;
    if (original) {
      sameReceipt(original, event);
      if (input.action !== 'select' || input.ownerKind !== 'company') {
        checked = await facts(store, silo, selected, loadConfiguration);
      }
    } else {
      checked = company ?? await facts(store, silo, selected, loadConfiguration);
    }
    return { status: 'loaded' as const, rows, original, checked, selected, event };
  } catch (error) {
    let failure = new Error('Selection history unavailable', { cause: error });
    if (error instanceof Error) {
      failure = error;
    }
    return { status: 'failed' as const, failure };
  }
}

/** Read a member's chosen account and whether it can be used now. */
export async function readConnectionSelection(store: EventStore, binding: Binding,
  userId: string, serverId: string, options: PersonalSelectionRead = {}) {
  const { loadConfiguration, toolName } = options;
  if (!id.safeParse(userId).success || !id.safeParse(serverId).success) {
    throw new SelectionInputInvalid('Selection input invalid');
  }
  const subject = selectionSubject(userId, serverId);
  /** Load the saved choice and decide whether the member also needs a grant for the tool. */
  async function prepare() {
    const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
    const state = foldConnectionSelection(rows);
    let checked;
    if (state.selected?.userId === userId && state.selected.serverId === serverId) {
      checked = await facts(store, binding.silo, state.selected, loadConfiguration, toolName);
    }
    const checkToolGrant = options.requireGrant === true || checked !== undefined;
    return { state, checked, checkToolGrant };
  }
  let prepared;
  try {
    prepared = await prepare();
  } finally {
    // Decide access once, including when selection or profile history could not be loaded.
    if (prepared?.checkToolGrant === false) {
      await readActiveMember(store, binding, userId);
    } else {
      await access(store, binding, userId, serverId);
    }
  }
  const { state, checked } = prepared;
  const unavailable = { status: ConnectionSelectionStatus.Unavailable, sequence: state.sequence };
  if (!checked?.available || !state.selected) {
    return unavailable;
  }
  if (checked.oauth) {
    // Check data changes after the single permission decision, without a read authority fence.
    checked.positions.set(subject, state.sequence);
    // Allow catalogue renewal while still requiring the same policy and current evidence.
    checked.positions.delete(`mcp-${serverId}`);
    if (!await checked.oauth.configurationCurrent()) {
      return unavailable;
    }
    const serverExpiresAt = await checked.currentServerExpiry();
    if (serverExpiresAt === null) {
      return unavailable;
    }
    try {
      await confirmPositions(store, checked.positions, performance.now() + 10_000);
    } catch (error) {
      if (error instanceof SelectionConflict) {
        return unavailable;
      }
      throw error;
    }
    const status = accountStatus(checked.oauth, serverExpiresAt, options.includeExpiredOAuth === true);
    if (status === ConnectionSelectionStatus.Unavailable) {
      return unavailable;
    }
    return { status, sequence: state.sequence,
      profileId: state.selected.profileId, profileRevision: checked.oauth.profileRevision,
      generation: checked.oauth.generation, ...savedAssistantConsent(state.selected) };
  }
  return { status: ConnectionSelectionStatus.SavedUnverified, sequence: state.sequence,
    profileId: state.selected.profileId, profileRevision: state.selected.profileRevision };
}

/** Pass the original review only for the final check before releasing a candidate key. */
export async function requirePersonalConnectionAccess(
  store: Parameters<typeof authorityFence>[0], binding: Binding, userId: string, serverId: string,
  writing: boolean | PersonalKeyReview = false,
)
{
  return access(store, binding, userId, serverId, writing);
}
