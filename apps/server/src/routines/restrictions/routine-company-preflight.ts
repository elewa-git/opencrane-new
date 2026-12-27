/** @file Check access to the company tool before a routine can use the saved connection. */
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';
import { snapshotPositions } from '@opencrane/event-store-reads-summary/positions';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { permissionAllowed } from '@opencrane/authz-checks/permission-refusals';
import { grantStream, memberAuthorisation, ResourceSubject } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { CompanyProfileStatus, ProfileAction } from '@opencrane/events-connections/profiles';
import { GrantEventType } from '@opencrane/events-grants/changes';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import {
  mcpOAuthConfigurationDataSchema, OAuthConfigurationStatus, OAuthEventType,
} from '@opencrane/events-connections/oauth';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { readCurrentCompanyProfile } from '@opencrane/tools-accounts-company/profile';
import { companySelectionFacts } from '@opencrane/tools-credentials-company/selection';
import { foldCompanyConnection } from '@opencrane/tools-credentials-company/bearer';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { groupMembership } from '@opencrane/people-access/paying-group';
import { history } from '@opencrane/event-store/event-history';

import { appendTimeoutMs, evidenceTimeoutMs } from '../choices.ts';
import type { RoutineAuthority } from '../verification.types.ts';

/** Use the same profile evidence contract as the Models account check. */
type CompanyProfileReader = NonNullable<Parameters<typeof companySelectionFacts>[4]>;

type Run = NonNullable<RoutineState['activeRun']>;

/** Refuse a missing or non-remote registration before checking the destination origin. */
function destinationDigest(rows: StoredEvent[])
{
  /** Find the last registration even when later events record other tool settings. */
  function isRegistration(row: StoredEvent)
  {
    return row.event.type === ToolRegistrationEventType.Registered;
  }
  const registration = rows.findLast(isRegistration);
  const data = registration?.event.data;
  if (!data || typeof data !== 'object' || !('kind' in data) ||
      data['kind'] !== ToolServerSource.Remote || !('locator' in data) ||
      typeof data['locator'] !== 'string')
    refuse();
  const destination = new URL(data['locator']).origin;
  return sha256HexOfJson(destination);
}

/** Check that the reviewed name and revision still identify the saved tool. */
function matchesExactTool(rows: StoredEvent[], run: Run)
{
  const saved = run.definition.tool;
  if (!saved || saved.costCents !== 0)
    return false;
  const policy = toolPolicyFromRows(rows);
  const savedName = saved.name;
  /** Compare each reviewed tool with the name recorded in the routine. */
  function matchesName(tool: (typeof policy.tools)[number])
  {
    return tool.name === savedName;
  }
  const current = policy.tools.find(matchesName);
  return policy.published && policy.connectionId === run.definition.connectionId &&
    policy.policyRevision === saved.policyRevision &&
    policy.catalogue?.schemaDigest === saved.schemaDigest &&
    destinationDigest(rows) === saved.destinationDigest &&
    current?.reviewed === true && current.mode === ToolMode.Allow && current.costCents === 0 &&
    current.revision === saved.revision;
}

/** Require the account and the routine to cover every scope used by the tool. */
function requireToolScopes(run: Run,
  facts: Awaited<ReturnType<typeof companySelectionFacts>>)
{
  const saved = run.definition.tool;
  if (!saved)
    refuse();
  const requiredScopes = facts.toolScopes[saved.name];
  if (!requiredScopes)
    refuse();
  for (const scope of requiredScopes) {
    if (!facts.scopes.includes(scope) || !run.definition.scopes.includes(scope))
      refuse();
  }
}

/** Check the reviewed revision before accepting the tool’s required scopes. */
function requireExactTool(rows: StoredEvent[], run: Run,
  facts: Awaited<ReturnType<typeof companySelectionFacts>>)
{
  if (!matchesExactTool(rows, run))
    refuse();
  requireToolScopes(run, facts);
}

/** Match the latest ready OAuth settings to the checked configuration. */
function requireRecordedConfiguration(rows: StoredEvent[], serverId: string, digest: string)
{
  /** Locate recorded OAuth settings on the server stream. */
  function isConfigurationChange(row: StoredEvent)
  {
    return row.event.type === OAuthEventType.ConfigurationRecorded;
  }
  const latest = rows.findLast(isConfigurationChange);
  if (!latest)
    refuse();
  const change = mcpOAuthConfigurationDataSchema.parse(latest.event.data);
  if (change.serverId !== serverId || change.status !== OAuthConfigurationStatus.Ready ||
      change.configurationDigest !== digest)
    refuse();
}

/** Report an unavailable company connection without revealing private account details. */
function refuse(): never
{
  throw new Error('Routine company unavailable');
}

/** Require the same company selection and profile revision recorded for the run. */
function requireChoice(rows: StoredEvent[], run: Run)
{
  const selection = foldConnectionSelection(rows);
  const choice = selection.selected;
  const definition = run.definition;
  if (!choice || choice.action !== ProfileAction.Select || choice.ownerKind !== ConnectionOwner.Company ||
      choice.userId !== definition.ownerId || choice.connectionId !== definition.connectionId ||
      choice.profileId !== definition.profileId ||
      choice.profileRevision !== definition.profileRevision) {
    refuse();
  }
  return { choice, sequence: selection.sequence };
}

/** Reject a profile that no longer matches the selected company connection. */
function requireSavedProfile(rows: StoredEvent[], run: Run)
{
  const profile = foldCompanyConnection(rows);
  const saved = profile.data;
  const definition = run.definition;
  if ((profile.status !== CompanyProfileStatus.SavedUnverified &&
       profile.status !== CompanyProfileStatus.Verified) || !saved ||
      profile.sequence !== definition.profileRevision ||
      profile.sequence !== definition.connectionRevision ||
      saved.serverId !== definition.serverId ||
      saved.profile !== definition.profileId ||
      saved.activation.connectionId !== definition.connectionId) {
    refuse();
  }
  return saved;
}

/** Read only the grant changes that apply to this tool server. */
function readGrant(row: StoredEvent, serverId: string)
{
  if (row.event.type !== GrantEventType.Given && row.event.type !== GrantEventType.Revoked)
    refuse();
  const granted = row.event.type === GrantEventType.Given;
  const schema = granted ? grantGivenDataSchema : grantRevokedDataSchema;
  const data = schema.parse(row.event.data);
  if (data.resourceType !== AssistantGrantResource.ToolServer || data.resourceId !== serverId)
    refuse();
  return { granted, granteeId: data.granteeId, granteeKind: data.granteeKind };
}

/** Keep the latest permission changes for the owner, assistant and teams. */
function foldServerGrants(rows: StoredEvent[], run: Run, serverId: string)
{
  const definition = run.definition;
  const teamGrants = new Map<string, boolean>();
  const teamReceipts = new Map<string, StoredEvent[]>();
  const relevantReceipts: StoredEvent[] = [];
  let ownerGranted = false;
  let assistantGranted = false;
  for (const row of rows) {
    const grant = readGrant(row, serverId);
    const legacyRevocation = !grant.granted && grant.granteeKind === undefined;
    if (grant.granteeId === definition.ownerId &&
        (grant.granteeKind === GranteeKind.Member || legacyRevocation)) {
      ownerGranted = grant.granted;
      relevantReceipts.push(row);
    }
    if (grant.granteeId === definition.assistantId &&
        (grant.granteeKind === GranteeKind.Assistant || legacyRevocation)) {
      assistantGranted = grant.granted;
      relevantReceipts.push(row);
    }
    if (grant.granteeKind === GranteeKind.Team || legacyRevocation) {
      teamGrants.set(grant.granteeId, grant.granted);
      const receipts = teamReceipts.get(grant.granteeId) ?? [];
      receipts.push(row);
      teamReceipts.set(grant.granteeId, receipts);
    }
  }
  return { ownerGranted, assistantGranted, teamGrants, teamReceipts, relevantReceipts };
}

/** Confirm the owner still belongs to a team that grants access. */
async function requireTeamGrants(authority: RoutineAuthority, run: Run, deadline: number,
  saved: ReturnType<typeof foldServerGrants>, positions: Map<string, number>)
{
  const { store, binding, silo } = authority;
  let ownerGranted = saved.ownerGranted;
  for (const [teamId, granted] of saved.teamGrants) {
    if (!granted)
      continue;
    const teamSubject = `team-${teamId}`;
    const teamRows = await history(store, teamSubject, silo, deadline);
    positions.set(teamSubject, teamRows.at(-1)?.sequence ?? 0);
    try {
      await groupMembership(store, silo, run.definition.ownerId, teamId, { binding, deadline });
      ownerGranted = true;
      saved.relevantReceipts.push(...saved.teamReceipts.get(teamId) ?? []);
    } catch {
      // A grant to a group gives no access without current group membership.
    }
  }
  return ownerGranted;
}

/** Check current permissions and retain their stream positions for the write. */
async function requireServerGrants(authority: RoutineAuthority, run: Run, deadline: number)
{
  const { store, binding, silo } = authority;
  if (binding.silo !== silo)
    refuse();
  const definition = run.definition;
  const serverId = definition.serverId!;
  const subject = grantStream(AssistantGrantResource.ToolServer, serverId);
  const rows = await history(store, subject, silo, deadline);
  const positions = new Map([[subject, rows.at(-1)?.sequence ?? 0]]);
  const saved = foldServerGrants(rows, run, serverId);
  const ownerGranted = await requireTeamGrants(authority, run, deadline, saved, positions);
  if (!ownerGranted || !saved.assistantGranted)
    refuse();
  const auth = memberAuthorisation(binding);
  for (const row of saved.relevantReceipts) {
    if (!await auth.applied(row.event.id))
      refuse();
  }
  const resource = AssistantGrantResource.ToolServer;
  const owner = await auth.use(ResourceSubject.Person, definition.ownerId, resource, serverId);
  const assistant = await auth.use(
    ResourceSubject.Assistant, definition.assistantId, resource, serverId,
  );
  if (!permissionAllowed(owner) || !permissionAllowed(assistant))
    refuse();
  return positions;
}

/** Require an explicit version when checking a company credential. */
const custodyVersionText = z.string();
/** Reject missing or empty custody versions before the sender can use the account. */
const custodyVersionSchema = z.object({ custodyRecordVersion: custodyVersionText.min(1) });

/** Require the chosen account generation and all saved scopes before trusting its custody version. */
function requireCompanyAccount(
  definition: Run['definition'],
  selected: ReturnType<typeof requireChoice>,
  savedProfile: ReturnType<typeof requireSavedProfile> | undefined,
  facts: Awaited<ReturnType<typeof companySelectionFacts>>,
  profileEvidence: Awaited<ReturnType<CompanyProfileReader>>,
)
{
  const credential = custodyVersionSchema.safeParse(profileEvidence);
  if (!credential.success)
    refuse();
  const custodyRecordVersion = credential.data.custodyRecordVersion;
  if (!savedProfile || facts.accountId !== definition.companyAccountId ||
      facts.binding.accountDigest !== selected.choice.accountDigest ||
      facts.binding.generation !== savedProfile.activation.generation ||
      facts.binding.generation !== selected.choice.generation) {
    refuse();
  }
  for (const scope of definition.scopes) {
    if (!facts.scopes.includes(scope))
      refuse();
  }
  return custodyRecordVersion;
}

/** Bind the final custody check to the profile and version verified for this occurrence. */
function credentialConfirmation(
  custodyRecordVersion: string,
  readProfile: CompanyProfileReader,
  profileRows: StoredEvent[],
  profileEvidence: Awaited<ReturnType<CompanyProfileReader>>,
)
{
  /** Refuse a changed credential version before use. */
  async function confirmCredentialUse(authorisedVersion: string)
  {
    try {
      if (authorisedVersion !== custodyRecordVersion)
        refuse();
      // Check custody again when the sender is ready to use the credential.
      const current = await readProfile(profileRows);
      if (!isDeepStrictEqual(current, profileEvidence))
        refuse();
      const checked = custodyVersionSchema.parse(current);
      return checked.custodyRecordVersion;
    } catch {
      refuse();
    }
  }
  return confirmCredentialUse;
}

/** Check the exact company choice and verified profile after the recorded computer wakes. */
export async function checkRoutineCompanyPreflight(authority: RoutineAuthority, run: Run,
  computerGeneration: number, loadConfiguration: OAuthConfigurationLoader,
  readProfile: CompanyProfileReader)
{
  try {
    const { store, silo } = authority;
    const definition = run.definition;
    if (definition.connectionKind !== ToolAccountMode.Company || !definition.serverId ||
        computerGeneration < 1)
      refuse();
    const deadline = performance.now() + evidenceTimeoutMs;
    const selectionSubject =
      `connection-selection-${definition.ownerId}-${definition.serverId}`;
    const selectionRows = await history(store, selectionSubject, silo, deadline);
    const selected = requireChoice(selectionRows, run);
    let savedProfile: ReturnType<typeof requireSavedProfile> | undefined;
    let profileRows: StoredEvent[] = [];
    let profileEvidence: Awaited<ReturnType<CompanyProfileReader>>;
    /** Keep a separate copy of the checked profile for later comparisons. */
    async function checkedReader(rows: StoredEvent[])
    {
      savedProfile = requireSavedProfile(rows, run);
      profileRows = rows;
      // Keep the original account separate if a trusted reader reuses a mutable object.
      profileEvidence = structuredClone(await readProfile(rows));
      return profileEvidence;
    }
    const facts = await companySelectionFacts(store, silo, selected.choice,
      loadConfiguration, checkedReader);
    const custodyRecordVersion = requireCompanyAccount(
      definition, selected, savedProfile, facts, profileEvidence,
    );
    const serverRows = await history(store, `mcp-${definition.serverId}`, silo, deadline);
    requireExactTool(serverRows, run, facts);
    requireRecordedConfiguration(serverRows, definition.serverId,
      facts.oauth.configurationDigest);
    const positions = new Map(facts.positions);
    positions.set(selectionSubject, selected.sequence);
    const grants = await requireServerGrants(authority, run, deadline);
    for (const [subject, position] of grants)
      positions.set(subject, position);
    /** Recheck account settings and permissions before the conditional append. */
    async function confirmCurrent()
    {
      try {
        const currentDeadline = performance.now() + appendTimeoutMs;
        if (!isDeepStrictEqual(await readProfile(profileRows), profileEvidence) ||
            Date.now() >= facts.expiresAt || !await facts.oauth.configurationCurrent()) {
          refuse();
        }
        // Check all company streams at one log position. A guarded append also checks
        // the global position it captured before calling this function.
        const snapshot = await snapshotPositions(store, positions, currentDeadline);
        if (!await facts.oauth.configurationCurrent())
          refuse();
        if (Date.now() >= facts.expiresAt)
          refuse();
        // Read the credential again inside the conditional append. Its captured resource
        // version must still match after the other awaited company checks.
        if (!isDeepStrictEqual(await readProfile(profileRows), profileEvidence))
          refuse();
        return snapshot;
      } catch {
        refuse();
      }
    }
    const confirmCredentialUse = credentialConfirmation(
      custodyRecordVersion, readProfile, profileRows, profileEvidence,
    );
    await confirmCurrent();
    return { occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: facts.oauth.configurationDigest,
      custodyRecordVersion, confirmCurrent, confirmCredentialUse };
  } catch {
    refuse();
  }
}

/** Prepare one internal company check using saved records and private credential custody. */
export function routineCompanyPreflightFromCustody(store: EventStore, binding: Binding,
  silo: string, loadConfiguration: OAuthConfigurationLoader,
  custody: Parameters<typeof readCurrentCompanyProfile>[0])
{
  const authority = { store, binding, silo };
  const readProfile = readCurrentCompanyProfile(custody);
  /** Check one run against the profile in private custody. */
  async function preflight(run: Run, computerGeneration: number)
  {
    return checkRoutineCompanyPreflight(authority, run, computerGeneration,
      loadConfiguration, readProfile);
  }
  return preflight;
}
