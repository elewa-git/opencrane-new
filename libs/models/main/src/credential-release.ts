/** @file Match the saved decision to current access and record each credential release. */

import { isDeepStrictEqual } from 'node:util';

import { requireTrackedPosition } from '@opencrane/authz-tools';
import { AppendStatus } from '@opencrane/event-store-receipts';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { ProfileAction } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { credentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import type { CredentialRelease as Release } from '@opencrane/events-tools-credentials/types';
import { CredentialOwner } from '@opencrane/events-tools-credentials/values';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { assistantMayUsePersonalKey } from '@opencrane/tools-credentials-consent';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { requireProfile, requireSelection } from '@opencrane/tools-credentials-release/account';
import { requireDecision, requireLifetime } from '@opencrane/tools-credentials-release/decision';
import { refuse } from '@opencrane/tools-credentials-release/refusal';
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';

import type { SelectionDependencies } from './connection-selection.types.ts';
import type {
  CredentialAccess, CredentialAuditRequest, PrepareCredentialAccess, PreparedCredentialRelease,
} from './credential-release.types.ts';
import {
  routineCompanyAskFacts, routineCompanyReleaseFacts,
} from './routine-company-release.ts';

/** Allow two seconds for live permission checks, subject to earlier caller and account expiry. */
export const credentialAccessMs = 2_000;

/** Decide whether the caller can record, recover or claim a release for immediate use. */
export const ReleaseAction = {
  /** Record an audit or confirm an identical receipt already saved for this call. */
  Append: 'append',
  /** Read the original receipt without granting another send. */
  Recover: 'recover',
  /** Require a fresh append before custody may supply the credential. */
  Claim: 'claim',
} as const;

/** Allow ten seconds to load the saved history before starting the live permission check. */
const historyWindowMs = 10_000;

/** Retry only a conflict that proves the previous attempt was never published. */
const maximumConflictRetries = 2;

/** Confirm the audit only after matching its identity and every saved field. */
const confirmedReceipt = 'confirmed' as const;

type AuditAction = (typeof ReleaseAction)[keyof typeof ReleaseAction];

/** Collect current account and permission records with the positions to check before use. */
export async function credentialReleaseEvidence(store: EventStore, silo: string,
  decisionId: string, release: Release, settings: SelectionDependencies = {},
): Promise<PreparedCredentialRelease['evidence']>
{
  const { loadConfiguration, readCompanyProfile } = settings;
  requireLifetime(release);
  const deadline = performance.now() + historyWindowMs;
  const positions = new Map<string, number>();

  /** Keep the last position of each stream so the caller can check it again before use. */
  async function read(subject: string)
  {
    const rows = await history(store, subject, silo, deadline);
    positions.set(subject, rows.at(-1)?.sequence ?? 0);
    return rows;
  }
  const decisions = await read(`decision-${release.requestId}`);
  const decision = requireDecision(decisions, decisionId, release);
  if (release.ownerKind === CredentialOwner.Company) {
    if (!loadConfiguration || !readCompanyProfile) {
      refuse();
    }
    const ask = await routineCompanyAskFacts(store, silo, release, deadline);
    positions.set(ask.subject, ask.position);
    const company = await routineCompanyReleaseFacts(store, silo, release,
      loadConfiguration, readCompanyProfile);
    for (const [subject, position] of company.positions) {
      positions.set(subject, position);
    }
    const receipts = await read(`credential-${release.requestId}`);
    const oauth = { expiresAt: company.expiresAt,
      configurationCurrent: company.configurationCurrent };
    return { decision, positions, receipts, company, oauth,
      expiresAt: Math.min(company.expiresAt, ask.expiresAt) };
  }
  const selectedRows = await read(`connection-selection-${release.userId}-${release.serverId}`);
  const selection = foldConnectionSelection(selectedRows);
  const profileRows = await read(
    `connection-${release.userId}-${release.serverId}-${release.profileId}`);
  const profile = foldConnection(profileRows);
  const control = `connection-control-${release.userId}-${release.serverId}`;
  const controlPosition = await store.head(control, deadline);
  positions.set(control, controlPosition);
  const serverRows = await read(`mcp-${release.serverId}`);
  const server = connectionServer(serverRows, release.connectionId);
  let oauth: Awaited<ReturnType<typeof selectedPersonalAccount>> = null;
  if (selection.selected?.action === ProfileAction.Select) {
    oauth = await selectedPersonalAccount(profileRows, serverRows, selection.selected,
      loadConfiguration, release.toolName);
    requireCurrentAccount(oauth, loadConfiguration);
  }
  requireSelection(selection, controlPosition, release, oauth?.profileRevision);
  const assistantRows = await read(`assistant-${release.assistantId}`);
  if (!assistantMayUsePersonalKey(selection.selected!, release.assistantId, assistantRows)) {
    refuse();
  }
  requireProfile(profile, server, release, oauth !== null);
  const receipts = await read(`credential-${release.requestId}`);
  return { decision, positions, receipts, profile: profile.data!, oauth,
    expiresAt: Math.min(server.expiresAt, oauth?.expiresAt ?? Infinity) };
}

/** Reject expired accounts and require verification when the caller supplies provider settings. */
function requireCurrentAccount(
  account: Awaited<ReturnType<typeof selectedPersonalAccount>>,
  loadConfiguration: SelectionDependencies['loadConfiguration'],
)
{
  if (loadConfiguration && !account)
    refuse();
  if (account && Date.now() >= account.expiresAt)
    refuse();
}

/** Tie the release receipt to the original decision, turn and permit. */
function auditEvent(silo: string, release: Release, decision: EventEnvelope)
{
  const eventId = `${decision.id}:release`;

  /** Record permission to release a credential before reading it from custody. */
  const released = 'credential.released';
  const event = envelope(silo, `credential-${release.requestId}`, released,
    release, eventId, new Date(release.issuedAt));
  event.correlation = { ...decision.correlation, request: decision.id,
    conversation: release.conversationId, turn: release.turnId, permit: release.permitId };
  return event;
}

/** Accept only one saved receipt with the exact expected event and a valid position. */
function confirmed(rows: StoredEvent[], expected: EventEnvelope)
{
  const row = rows[0];
  if (rows.length !== 1 || !row || row.sequence <= 0 ||
      !isDeepStrictEqual(row.event, expected)) {
    refuse();
  }
  // Return evidence only. A receipt cannot reconstruct a lease, even after a restart.
  return { status: confirmedReceipt, eventId: row.event.id, sequence: row.sequence };
}

/** Preserve a membership refusal even when a later audit or lock failure hides its cause. */
export function monitorCredentialAccess(
  access: CredentialAccess, remember: (refusal: MemberAccessRefused) => void,
): CredentialAccess
{
  /** Save the original access failure and leave the caller's rejection unchanged. */
  async function checkAccess()
  {
    try {
      await access.checkAccess();
    } catch (error) {
      if (error instanceof MemberAccessRefused)
        remember(error);
      throw error;
    }
  }
  return { deadline: access.deadline, checkAccess };
}

/** Audit an already authorised call. The trusted caller supplies live dispatch checks. */
export async function confirmCredentialRelease(store: EventStore, silo: string,
  request: CredentialAuditRequest, prepareAccess: PrepareCredentialAccess,
  action: AuditAction = ReleaseAction.Append)
{
  let refusal: MemberAccessRefused | undefined;

  /** Keep the member's refusal even if the store later reports a write failure. */
  function remember(error: MemberAccessRefused)
  {
    refusal = error;
  }

  /** Preserve the first permission deadline for all later audit checks. */
  async function prepare()
  {
    const access = await prepareAccess();
    return monitorCredentialAccess(access, remember);
  }
  try {
    const receipt = await confirm(store, silo, request, prepare, action);
    if (refusal) {
      throw refusal;
    }
    return receipt;
  } catch (error) {
    if (refusal) {
      throw refusal;
    }
    if (error instanceof MemberAccessRefused) {
      throw error;
    }
    // Keep store failures and invalid input out of outward errors.
    return refuse();
  }
}

/** Check the owner and gather history before the short access check starts. */
async function prepareEvidence(store: EventStore, silo: string, request: CredentialAuditRequest)
{
  try {
    const { requesterId, decisionId } = request;
    const release = credentialReleaseSchema.parse(request.release);
    if (release.userId !== requesterId || release.ownerId !== requesterId) {
      refuse();
    }
    const evidence = await credentialReleaseEvidence(store, silo, decisionId, release, request);
    return { release, evidence };
  } catch {
    return null;
  }
}

/** Check permission before disclosing whether the supplied release was valid. */
async function confirm(store: EventStore, silo: string, request: CredentialAuditRequest,
  prepareAccess: PrepareCredentialAccess, action: AuditAction)
{
  // Finish validation and history before the caller starts its two-second access check.
  const prepared = await prepareEvidence(store, silo, request);
  const access = await prepareAccess();
  // Report the caller's permission refusal before any validation or saved-evidence failure.
  if (!prepared) {
    refuse();
  }
  return confirmPreparedCredentialRelease(store, silo, prepared, access, action);
}

/** Recheck live access and positions against facts prepared for this one request. */
export async function confirmPreparedCredentialRelease(store: EventStore, silo: string,
  prepared: PreparedCredentialRelease, access: CredentialAccess, action: AuditAction)
{
  const { release, evidence } = prepared;
  const deadline = Math.min(access.deadline, store.clock.now() + credentialAccessMs,
    store.clock.now() + release.expiresAt - Date.now());
  if (!Number.isFinite(deadline)) {
    refuse();
  }

  /** Recheck rights, observed positions and expiry before accepting the release. */
  async function checkAccess()
  {
    await access.checkAccess();
    if ('company' in evidence) {
      await evidence.company.executionCurrent();
    }
    if (evidence.oauth && !await evidence.oauth.configurationCurrent()) {
      refuse();
    }
    for (const [subject, position] of evidence.positions) {
      const saved = { silo, subject, position };
      await requireTrackedPosition(store, saved, release.serverId, deadline);
    }
    requireLifetime(release);
    if (!Number.isFinite(evidence.expiresAt) || Date.now() >= evidence.expiresAt ||
        store.clock.now() >= deadline) {
      refuse();
    }
  }
  const event = auditEvent(silo, release, evidence.decision);
  await checkAccess();
  if (evidence.receipts.length !== 0) {
    if (action === ReleaseAction.Claim) {
      refuse();
    }
    return confirmed(evidence.receipts, event);
  }
  if (action === ReleaseAction.Recover) {
    refuse();
  }
  const command = { event, expectedSequence: 0, historyChecked: true as const,
    checkAccess, deadline };
  let result = await store.append(command);
  // Another request can move the global position without changing this call's access.
  // Retry a known conflict only when the write never reached the event log.
  for (let attempt = 0;
    attempt < maximumConflictRetries && result.status === AppendStatus.Conflict;
    attempt += 1)
  {
    result = await store.append(command);
  }
  if (result.status === AppendStatus.Unavailable) {
    throw result.cause;
  }
  if (action === ReleaseAction.Claim && result.outcome?.kind !== AppendStatus.Appended) {
    refuse();
  }
  // An ambiguous append returns no receipt. A later invocation reads the original id.
  const rows = await history(store, event.subject, silo, deadline);
  const receipt = confirmed(rows, event);
  evidence.positions.set(event.subject, receipt.sequence);
  await checkAccess();
  return receipt;
}
