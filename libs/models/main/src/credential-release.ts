/** @file Match the saved decision to current access and record each credential release. */

import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { isDeepStrictEqual } from 'node:util';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { approvalUsed, DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { credentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import type { CompanyCredentialRelease, CredentialRelease as Release }
  from '@opencrane/events-tools-credentials/types';
import { CredentialOwner, maximumReleaseLifetimeMs }
  from '@opencrane/events-tools-credentials/values';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';
import { foldConnectionSelection } from '@opencrane/tools-credentials-history/selection';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { selectedPersonalAccount } from '@opencrane/tools-credentials-selection/personal';
import { assistantMayUsePersonalKey } from '@opencrane/tools-credentials-consent';
import { connectionAccount } from '@opencrane/tools-credentials-profiles/account';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { routineCompanyAskFacts, routineCompanyReleaseFacts }
  from './routine-company-release.ts';
import type { CompanyProfileReader } from './connection-selection.types.ts';
import { requireTrackedPosition } from '@opencrane/authz/checks/mcp-position';

type Access = { deadline: number; checkAccess: () => Promise<void> };
type Activation = NonNullable<ReturnType<typeof foldConnection>['data']>['activation'];

function refuse(): never {
  throw new Error('Release unavailable');
}
/** Refuse a future, expired or overlong release before reading its decision. */
function requireLifetime(release: Release) {
  const now = Date.now();
  if (release.issuedAt > now || release.expiresAt <= now ||
      release.expiresAt - release.issuedAt > maximumReleaseLifetimeMs ||
      release.expiresAt <= release.issuedAt) {
    refuse();
  }
}
/** Match the approved tool and its lease to the first saved decision. */
function requireDecision(rows: StoredEvent[], decisionId: string, release: Release) {
  const event = rows[0]?.event;
  const parsed = decisionRecordedDataSchema.safeParse(event?.data);
  if (!event || !validDecisionEvent(rows, decisionId, release) || !parsed.success) {
    refuse();
  }
  const decision = parsed.data;
  const expected = { ...decision, route: DecisionRoute.Mcp, outcome: DecisionOutcome.Allow, release,
    requesterId: release.userId, assistantId: release.assistantId,
    conversationId: release.conversationId, turnId: release.turnId,
    requestId: release.requestId, permitId: release.permitId,
    serverId: release.serverId, toolName: release.toolName };
  if (!isDeepStrictEqual(decision, expected)) {
    refuse();
  }
  if (release.ownerKind === CredentialOwner.Company && !companyDecisionMatches(event, decision, release)) {
    refuse();
  }
  return event;
}
function validDecisionEvent(rows: StoredEvent[], decisionId: string, release: Release) {
  const event = rows[0]?.event;
  const started = rows[1]?.event;
  const validStart = rows.length === 2 && started?.type === 'tool.dispatch_started' &&
    started.id === `${release.requestId}:tool-dispatch-started`;
  return (rows.length === 1 || validStart) && event?.id === decisionId &&
    event.type === 'decision.recorded' && event.source === 'models' &&
    event.principal?.kind === 'system' && event.principal.id === 'models';
}
/** Require the decision to use the approval named by the company release. */
function companyDecisionMatches(event: EventEnvelope,
  decision: ReturnType<typeof decisionRecordedDataSchema.parse>,
  release: CompanyCredentialRelease) {
  return decision.reason === approvalUsed &&
    event.correlation.approval === release.approvalId;
}
/** Collect current account and permission records with the positions to check before use. */
export async function credentialReleaseEvidence(store: EventStore, silo: string,
  decisionId: string, release: Release, loadConfiguration?: OAuthConfigurationLoader,
  readCompanyProfile?: CompanyProfileReader) {
  requireLifetime(release);
  const deadline = performance.now() + 10_000;
  const positions = new Map<string, number>();
  async function read(subject: string) {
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
  if (selection.selected?.action === 'select') {
    oauth = await selectedPersonalAccount(profileRows, serverRows, selection.selected,
      loadConfiguration, release.toolName);
    if ((loadConfiguration && !oauth) || (oauth && Date.now() >= oauth.expiresAt)) {
      refuse();
    }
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
function requireSelection(selection: ReturnType<typeof foldConnectionSelection>,
  controlPosition: number, release: Release, oauthRevision?: number) {
  const selected = selection.selected;
  if (!selected || selected.action !== 'select' || selected.userId !== release.userId ||
      selected.serverId !== release.serverId || selected.connectionId !== release.connectionId ||
      selected.profileId !== release.profileId || selection.sequence !== release.selectionRevision ||
      (oauthRevision ?? selected.profileRevision) !== release.profileRevision || controlPosition !== 0) {
    refuse();
  }
}
function requireProfile(profile: ReturnType<typeof foldConnection>,
  server: ReturnType<typeof connectionServer>, release: Release, verified: boolean) {
  const saved = profile.data;
  if (!verified && profile.status !== 'saved_unverified') {
    refuse();
  }
  if (!saved ||
      profile.sequence !== release.profileRevision || saved.userId !== release.ownerId ||
      saved.serverId !== release.serverId || saved.profile !== release.profileId ||
      saved.activation.connectionId !== release.connectionId ||
      saved.activation.generation !== release.generation || !server.available ||
      server.policyRevision !== release.policyRevision ||
      saved.activation.endpointDigest !== server.endpointDigest) {
    refuse();
  }
  // Bind the account and granted scopes to saved metadata, never to caller labels.
  requireSavedAccount(saved.activation, release);
}
function requireSavedAccount(activation: Activation, release: Release) {
  const account = connectionAccount(activation) ?? null;
  const scopes = account?.scopes ?? [];
  if (release.accountDigest !== digest(account) || release.scopeDigest !== digest(scopes)) {
    refuse();
  }
}
function auditEvent(silo: string, release: Release, decision: EventEnvelope) {
  const eventId = `${decision.id}:release`;
  const event = envelope(silo, `credential-${release.requestId}`, 'credential.released',
    release, eventId, new Date(release.issuedAt));
  event.correlation = { ...decision.correlation, request: decision.id,
    conversation: release.conversationId, turn: release.turnId, permit: release.permitId };
  return event;
}
function confirmed(rows: StoredEvent[], expected: EventEnvelope) {
  const row = rows[0];
  if (rows.length !== 1 || !row || row.sequence <= 0 ||
      !isDeepStrictEqual(row.event, expected)) {
    refuse();
  }
  // Return evidence only. A receipt cannot reconstruct a lease, even after a restart.
  return { status: 'confirmed' as const, eventId: row.event.id, sequence: row.sequence };
}

/** Audit an already authorised call. The trusted caller supplies live dispatch checks. */
export async function confirmCredentialRelease(store: EventStore, silo: string,
  requesterId: string, decisionId: string, raw: unknown,
  prepareAccess: () => Promise<Access>, action: 'append' | 'recover' | 'claim' = 'append',
  loadConfiguration?: OAuthConfigurationLoader, readCompanyProfile?: CompanyProfileReader) {
  let refusal: MemberAccessRefused | undefined;
  async function prepare() {
    const access = await prepareAccess();
    async function checkAccess() {
      try {
        await access.checkAccess();
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          // Keep the access refusal if the store reports a later dependency failure.
          refusal = error;
        }
        throw error;
      }
    }
    return { deadline: access.deadline, checkAccess };
  }
  try {
    const receipt = await confirm(store, silo, requesterId, decisionId, raw, prepare, action,
      loadConfiguration, readCompanyProfile);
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
async function prepareEvidence(store: EventStore, silo: string, requesterId: string,
  decisionId: string, raw: unknown, loadConfiguration?: OAuthConfigurationLoader,
  readCompanyProfile?: CompanyProfileReader) {
  try {
    const release = credentialReleaseSchema.parse(raw);
    if (release.userId !== requesterId || release.ownerId !== requesterId) {
      refuse();
    }
    const evidence = await credentialReleaseEvidence(store, silo, decisionId, release,
      loadConfiguration, readCompanyProfile);
    return { release, evidence };
  } catch {
    return null;
  }
}
/** Keep the checked lease and the evidence collected for that request together. */
export interface PreparedCredentialRelease {
  /** Identify the single tool call authorised to use the account. */
  release: Release;
  /** Retain the observed positions so a later change can invalidate this permission. */
  evidence: Awaited<ReturnType<typeof credentialReleaseEvidence>>;
}

async function confirm(store: EventStore, silo: string, requesterId: string,
  decisionId: string, raw: unknown, prepareAccess: () => Promise<Access>,
  action: 'append' | 'recover' | 'claim', loadConfiguration?: OAuthConfigurationLoader,
  readCompanyProfile?: CompanyProfileReader) {
  // Finish validation and history before the caller starts its two-second access check.
  const prepared = await prepareEvidence(store, silo, requesterId, decisionId, raw,
    loadConfiguration, readCompanyProfile);
  const access = await prepareAccess();
  // Report the caller's permission refusal before any validation or saved-evidence failure.
  if (!prepared) {
    refuse();
  }
  return confirmPreparedCredentialRelease(store, silo, prepared, access, action);
}

/** Recheck live access and positions against facts prepared for this one request. */
export async function confirmPreparedCredentialRelease(store: EventStore, silo: string,
  prepared: PreparedCredentialRelease, access: Access, action: 'append' | 'recover' | 'claim') {
  const { release, evidence } = prepared;
  const deadline = Math.min(access.deadline, store.clock.now() + 2000,
    store.clock.now() + release.expiresAt - Date.now());
  if (!Number.isFinite(deadline)) {
    refuse();
  }
  async function checkAccess() {
    await access.checkAccess();
    if ('company' in evidence) {
      await evidence.company.executionCurrent();
    }
    if (evidence.oauth && !await evidence.oauth.configurationCurrent()) {
      refuse();
    }
    for (const [subject, position] of evidence.positions) {
      await requireTrackedPosition(store, silo, subject, position, release.serverId, deadline);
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
    if (action === 'claim') {
      refuse();
    }
    return confirmed(evidence.receipts, event);
  }
  if (action === 'recover') {
    refuse();
  }
  const command = { event, expectedSequence: 0, historyChecked: true as const,
    checkAccess, deadline };
  let result = await store.append(command);
  // Another request can move the global position without changing this call's access.
  // Retry only a proven unpublished conflict; a lost reply remains unknown.
  for (let attempt = 0; attempt < 2 && result.status === 'conflict'; attempt += 1) {
    result = await store.append(command);
  }
  if (result.status === 'unavailable') {
    throw result.cause;
  }
  if (action === 'claim' && result.outcome?.kind !== 'appended') {
    refuse();
  }
  // An ambiguous append returns no receipt. A later invocation reads the original id.
  const rows = await history(store, event.subject, silo, deadline);
  const receipt = confirmed(rows, event);
  evidence.positions.set(event.subject, receipt.sequence);
  await checkAccess();
  return receipt;
}
