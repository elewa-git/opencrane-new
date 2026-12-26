/** @file Recheck saved tool grants and membership before selecting a connection for a turn. */
import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { legacyIdentifierTextSchema } from '@opencrane/events-grants/legacy-identifier';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { z } from 'zod';
import {
  connectionSelectionCommandSchema as inputSchema,
  personalProfileMetadataSchema,
} from '@opencrane/protocol/personal-connections';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import type { Selection } from '@opencrane/tools-credentials-history/types';
import { activeMember, readActiveMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { connectionPositions } from './connection-positions.ts';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { companySelectionFacts } from './company-selection.ts';
import type {
  PersonalKeyReview, PersonalSelectionRead, SelectionDependencies,
} from './connection-selection.types.ts';
import { data } from '@opencrane/events-envelope/fields';
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';
import { savedAssistantConsent } from '@opencrane/tools-credentials-consent';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';

export class SelectionInputInvalid extends Error {}
export class SelectionConflict extends Error {}

const profileStatus = personalProfileMetadataSchema.shape.status.enum;

/** Decide whether a saved account can serve the next call or only appear in connection notices. */
export const ConnectionSelectionStatus = {
  /** No current selection with sufficient access and matching account evidence exists. */
  Unavailable: profileStatus.unavailable,
  /** The saved key still needs identity verification before use. */
  SavedUnverified: profileStatus.saved_unverified,
  /** The OAuth account is renewable. A turn must still wait for a fresh token. */
  RefreshRequired: 'refresh_required',
  /** The account matches the selected identity and its token is current. */
  Verified: profileStatus.verified,
} as const;

function selectionSubject(userId: string, serverId: string)
{
  return `connection-selection-${userId}-${serverId}`;
}
export function validSelectionIdentity(row: StoredEvent, selected: Selection)
{
  const event = row.event;
  const subject = selectionSubject(selected.userId, selected.serverId);
  return event.type === 'connection.selected' && event.subject === subject &&
    event.source === 'opencrane-server' &&
    event.principal?.kind === 'human' && event.principal.id === selected.userId &&
    event.id === digest([event.silo, subject, event.commandId]) &&
    (selected.action !== 'select' || selected.ownerKind !== 'company' ||
      selected.siloId === event.silo);
}

/** Rebuild only the explicit choice. Current profile and access checks happen separately. */
export function foldConnectionSelection(rows: StoredEvent[])
{
  let sequence = 0;
  let selected: Selection | null = null;
  for (const row of rows) {
    const parsed = connectionSelectedDataSchema.safeParse(row.event.data);
    selected = null;
    if (parsed.success && validSelectionIdentity(row, parsed.data) &&
        row.event.silo === rows[0]?.event.silo && row.event.subject === rows[0]?.event.subject &&
        parsed.data.expectedSequence === sequence && row.sequence > sequence &&
        parsed.data.action === 'select') {
      selected = parsed.data;
    }
    sequence = Math.max(sequence, row.sequence);
  }
  return { sequence, selected };
}
async function facts(store: EventStore, silo: string, selection: Selection,
  loadConfiguration?: OAuthConfigurationLoader, toolName?: string) {
  const deadline = performance.now() + 10_000;
  const serverSubject = `mcp-${selection.serverId}`;
  const rows = await history(store, serverSubject, silo, deadline);
  const server = connectionServer(rows, selection.connectionId);
  const policy = toolPolicyFromRows(rows);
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
/** Require the saved account to match every part of the selection. */
function profileMatchesSelection(profile: ReturnType<typeof foldConnection>,
  selection: Extract<Selection, { action: 'select' }>) {
  const saved = profile.data;
  return profile.status === profileStatus.saved_unverified && profile.sequence === selection.profileRevision &&
    saved?.userId === selection.userId && saved.serverId === selection.serverId &&
    saved.profile === selection.profileId &&
    saved.activation.connectionId === selection.connectionId;
}
/** Read direct and team grant receipts before confirming the connection's access. */
async function grantFacts(store: EventStore, binding: Binding, userId: string, serverId: string)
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
function savedTeamMembership(rows: StoredEvent[], userId: string) {
  let member = false;
  const receipts: StoredEvent[] = [];
  for (const row of rows) {
    if (data(row.event)['memberId'] !== userId) {
      continue;
    }
    receipts.push(row);
    if (row.event.type === 'team.member_added') {
      member = true;
    } else if (row.event.type === 'team.member_removed') {
      member = false;
    }
  }
  return { member, receipts };
}

/** Apply the latest matching grant or revocation, including older untyped revocations. */
function savedGrant(
  rows: StoredEvent[],
  serverId: string,
  kind: typeof GranteeKind.Member | typeof GranteeKind.Team,
  granteeId: string,
)
{
  let allowed = false;
  for (const row of rows) {
    const fields = data(row.event);
    if (fields['resourceType'] !== 'mcp_server' || fields['resourceId'] !== serverId ||
        fields['granteeId'] !== granteeId) {
      continue;
    }
    const untypedRevoke = row.event.type === GrantEventType.Revoked &&
      fields['granteeKind'] === undefined;
    if (fields['granteeKind'] !== kind && !untypedRevoke) {
      continue;
    }
    if (row.event.type === GrantEventType.Given) {
      allowed = true;
    } else if (row.event.type === GrantEventType.Revoked) {
      allowed = false;
    }
  }
  return allowed;
}
/** Check saved grants and projected permissions before confirming access for a write. */
async function access(
  store: EventStore, binding: Binding, userId: string, serverId: string,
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
async function confirmPositions(store: EventStore, positions: Map<string, number>, deadline: number) {
  for (const [subject, sequence] of positions) {
    if (await store.head(subject, deadline) !== sequence) {
      throw new SelectionConflict('Selection conflict');
    }
  }
}
function receipt(row: StoredEvent) {
  const selected = connectionSelectedDataSchema.parse(row.event.data);
  const status = selected.action === 'select' ? 'selected' as const : 'cleared' as const;
  return { status, sequence: row.sequence, changeRef: row.event.commandId };
}
function sameReceipt(row: StoredEvent, attempted: EventEnvelope) {
  const parsed = connectionSelectedDataSchema.safeParse(row.event.data);
  if (!parsed.success || !validSelectionIdentity(row, parsed.data) ||
      row.event.id !== attempted.id || row.event.silo !== attempted.silo ||
      row.event.subject !== attempted.subject || row.event.commandId !== attempted.commandId ||
      digest(parsed.data) !== digest(attempted.data)) {
    throw new SelectionConflict('Selection conflict');
  }
  return receipt(row);
}

function requireCurrentSelection(selection: Selection, rows: StoredEvent[],
  checked: { connectionId: string | null; available: boolean;
    oauth: { profileRevision: number } | null }) {
  let connectionId = checked.connectionId;
  if (selection.action === 'clear') {
    // Clear the saved binding even while a replacement installation has no discovery result.
    const state = foldConnectionSelection(rows);
    connectionId = state.selected?.connectionId ?? connectionId;
  }
  if (selection.expectedSequence !== (rows.at(-1)?.sequence ?? 0) ||
      selection.connectionId !== connectionId ||
      (selection.action === 'select' && (!checked.available ||
        (checked.oauth !== null && checked.oauth.profileRevision !== selection.profileRevision)))) {
    throw new SelectionConflict('Selection conflict');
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
async function saveSelection(store: EventStore, binding: Binding, userId: string, raw: unknown,
  dependencies: SelectionDependencies) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success || !id.safeParse(userId).success) {
    throw new SelectionInputInvalid('Selection input invalid');
  }
  const { changeRef, ...input } = parsed.data;
  const subject = selectionSubject(userId, input.serverId);
  const operationId = digest([binding.silo, subject, changeRef]);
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

async function prepareSelection(store: EventStore, silo: string, userId: string,
  command: z.infer<typeof inputSchema>, dependencies: SelectionDependencies) {
  const { loadConfiguration, readCompanyProfile } = dependencies;
  const { changeRef, ...input } = command;
  const payload = { ...input, userId };
  const subject = selectionSubject(userId, input.serverId);
  const operationId = digest([silo, subject, changeRef]);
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

type AccountEvidence = NonNullable<Awaited<ReturnType<typeof selectedPersonalAccount>>>;

/** Show renewal only in notices and refuse all accounts after the server review expires. */
function accountStatus(account: AccountEvidence, serverExpiresAt: number, includeExpiredOAuth: boolean)
{
  if (Date.now() >= serverExpiresAt) {
    return ConnectionSelectionStatus.Unavailable;
  }
  if (Date.now() < account.expiresAt) {
    return ConnectionSelectionStatus.Verified;
  }
  // Describe expected renewal only for status reads. This result never permits token release.
  if (includeExpiredOAuth && 'refreshable' in account && account.refreshable) {
    return ConnectionSelectionStatus.RefreshRequired;
  }
  return ConnectionSelectionStatus.Unavailable;
}

/** Pass the original review only for the final check before releasing a candidate key. */
export async function requirePersonalConnectionAccess(
  store: EventStore, binding: Binding, userId: string, serverId: string,
  writing: boolean | PersonalKeyReview = false,
)
{
  return access(store, binding, userId, serverId, writing);
}

function preservedConsent(command: z.infer<typeof inputSchema>, rows: StoredEvent[],
  original: StoredEvent | undefined) {
  if (command.action !== 'select' || command.ownerKind === 'company') return {};
  if (command.allowedAssistantIds !== undefined) {
    return { allowedAssistantIds: command.allowedAssistantIds };
  }
  // Keep consent when choosing another key. A retry keeps its original event's fields.
  let choice: Selection | null = foldConnectionSelection(rows).selected;
  if (original) choice = connectionSelectedDataSchema.parse(original.event.data);
  return savedAssistantConsent(choice);
}
