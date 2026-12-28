/** @file Read the saved routine evidence and verify the current company account and tool. */
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { ProfileAction } from '@opencrane/events-connections/profiles';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import type { CompanyCredentialRelease as Release } from '@opencrane/events-tools-credentials/types';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { companyApprovalFacts } from '@opencrane/routines-company-approval/approval';
import { approvedRunScopes } from '@opencrane/routines-company-approval/run';
import type { CompanyProfileReader } from '@opencrane/tools-credentials-choice/types';
import { foldCompanyConnection } from '@opencrane/tools-credentials-company/bearer';
import { companySelectionFacts } from '@opencrane/tools-credentials-company/selection';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { connectionServer, latestRegistration } from '@opencrane/tools-credentials-registration/server';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

/** Limit the company history reads and each later run check to ten seconds. */
const historyWindowMs = 10_000;

/** Read only the source and address shown in the approval. */
const destinationSchema = z.object({ kind: z.enum(ToolServerSource), locator: z.string() });

/** Stop the release without exposing account details. */
function refuse(): never
{
  throw new Error('Release unavailable');
}

/** Require an unexpired approval for this exact call and remember its position for the audit. */
export async function routineCompanyAskFacts(store: EventStore, silo: string,
  release: Release, deadline: number)
{
  const subject = `approval-${release.approvalId}`;
  const rows = await history(store, subject, silo, deadline);
  const approval = companyApprovalFacts(rows, release);
  if (!approval || Date.now() >= approval.expiresAt)
    refuse();
  return { subject, position: approval.position, expiresAt: approval.expiresAt };
}

/** Get the admitted scopes and return a check that the saved run has not changed. */
async function activeRun(store: EventStore, silo: string, release: Release, deadline: number)
{
  const subject = `routine-${release.routineId}`;
  const rows = await history(store, subject, silo, deadline);
  const frozenScopes = approvedRunScopes(rows, release);
  if (!frozenScopes)
    refuse();
  const position = rows.at(-1)?.sequence ?? 0;

  /** Refuse if the routine has changed since its history was read. */
  async function executionCurrent()
  {
    // Check the saved run separately from the short access watch.
    const latest = await store.head(subject, performance.now() + historyWindowMs);
    if (latest !== position)
      refuse();
  }
  return { executionCurrent, frozenScopes };
}

/** Require the company account that the owner selected. */
async function selectedChoice(store: EventStore, silo: string, release: Release,
  deadline: number)
{
  const subject = `connection-selection-${release.ownerId}-${release.serverId}`;
  const rows = await history(store, subject, silo, deadline);
  const selection = foldConnectionSelection(rows);
  const choice = selection.selected;
  if (!choice || choice.action !== ProfileAction.Select || choice.ownerKind !== ConnectionOwner.Company ||
      choice.profileId !== release.profileId ||
      choice.connectionId !== release.connectionId ||
      choice.profileRevision !== release.profileRevision ||
      selection.sequence !== release.selectionRevision) {
    refuse();
  }
  return { choice, subject, sequence: selection.sequence };
}

/** Compare the verified company account and scopes with the release. */
async function checkedCompany(store: EventStore, silo: string, release: Release,
  choice: Awaited<ReturnType<typeof selectedChoice>>['choice'],
  loadConfiguration: OAuthConfigurationLoader, readProfile: CompanyProfileReader)
{
  const facts = await companySelectionFacts(store, silo, choice,
    loadConfiguration, readProfile);
  if (facts.accountId !== release.companyAccountId ||
      facts.binding.accountDigest !== release.accountDigest ||
      facts.binding.generation !== release.generation ||
      digest(facts.scopes) !== release.scopeDigest) {
    refuse();
  }
  return facts;
}

/** Limit the tool to scopes accepted when the run began. */
function requireRequestedToolScopes(toolName: string, toolScopes: Record<string, string[]>,
  verifiedScopes: string[], frozenScopes: string[])
{
  const requiredScopes = toolScopes[toolName];
  if (!requiredScopes) {
    refuse();
  }
  // Keep the saved routine within the scopes accepted when its run began.
  for (const scope of requiredScopes) {
    if (!verifiedScopes.includes(scope) || !frozenScopes.includes(scope)) {
      refuse();
    }
  }
}

/** Name the registered destination in the form shown for approval. */
function currentDestination(serverRows: StoredEvent[])
{
  const registration = latestRegistration(serverRows);
  const registered = destinationSchema.safeParse(registration?.event.data);
  if (!registered.success) {
    refuse();
  }
  let destination = `Hosted: ${registered.data.locator}`;
  if (registered.data.kind === ToolServerSource.Remote) {
    destination = new URL(registered.data.locator).origin;
  }
  return destination;
}

/** Compare the saved company profile and its endpoint with the release. */
function accountMatches(profile: ReturnType<typeof foldCompanyConnection>,
  server: ReturnType<typeof connectionServer>, release: Release)
{
  const saved = profile.data;
  return saved && profile.sequence === release.profileRevision &&
    profile.sequence === release.connectionRevision &&
    saved.activation.generation === release.generation &&
    saved.activation.connectionId === release.connectionId &&
    saved.activation.endpointDigest === server.endpointDigest;
}

/** Check that the reviewed tool is published, allowed and unchanged. */
function toolMatches(policy: ReturnType<typeof toolPolicyFromRows>,
  server: ReturnType<typeof connectionServer>, release: Release)
{
  /** Find the tool that the release names. */
  function matchesTool(tool: { name: string })
  {
    return tool.name === release.toolName;
  }
  const tool = policy.tools.find(matchesTool);
  return server.available && policy.policyRevision === release.policyRevision &&
    policy.published && tool?.reviewed && tool.mode !== ToolMode.Block &&
    tool.revision === release.toolRevision && tool.costCents === 0 &&
    policy.catalogue?.schemaDigest === release.schemaDigest;
}

/** Refuse if the profile, tool or destination has changed. */
async function requireCurrentProfileAndTool(store: EventStore, silo: string,
  release: Release, deadline: number)
{
  const subject = `connection-company:${release.serverId}:${release.profileId}`;
  const rows = await history(store, subject, silo, deadline);
  const profile = foldCompanyConnection(rows);
  const serverRows = await history(store, `mcp-${release.serverId}`, silo, deadline);
  const server = connectionServer(serverRows, release.connectionId);
  const policy = toolPolicyFromRows(serverRows);
  const destination = currentDestination(serverRows);
  if (!accountMatches(profile, server, release) || !toolMatches(policy, server, release) ||
      digest(destination) !== release.destinationDigest) {
    refuse();
  }
}

/** Read the saved run and company choice before the caller starts its short access check. */
export async function routineCompanyReleaseFacts(store: EventStore, silo: string,
  release: Release, loadConfiguration: OAuthConfigurationLoader,
  readProfile: CompanyProfileReader)
{
  const deadline = performance.now() + historyWindowMs;
  const run = await activeRun(store, silo, release, deadline);
  const selection = await selectedChoice(store, silo, release, deadline);
  const facts = await checkedCompany(store, silo, release, selection.choice,
    loadConfiguration, readProfile);
  requireRequestedToolScopes(release.toolName, facts.toolScopes, facts.scopes, run.frozenScopes);
  await requireCurrentProfileAndTool(store, silo, release, deadline);
  const positions = new Map(facts.positions);
  positions.set(selection.subject, selection.sequence);
  return { positions, expiresAt: facts.expiresAt,
    configurationCurrent: facts.oauth.configurationCurrent,
    executionCurrent: run.executionCurrent };
}
