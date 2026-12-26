/** @file Send a personal credential once after verifying the decision and saving its audit. */

import { isDeepStrictEqual } from 'node:util';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Db } from '@opencrane/projections/db';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolCredentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import { CredentialOwner, maximumReleaseLifetimeMs }
  from '@opencrane/events-tools-credentials/values';
import { history } from '@opencrane/event-store/event-history';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { ConnectionStage } from '@opencrane/secrets/connection-custody-stage';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';
import { confirmCredentialRelease, confirmPreparedCredentialRelease, credentialReleaseEvidence,
  type PreparedCredentialRelease } from './credential-release.ts';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { requireTrackedPosition } from '@opencrane/authz/checks/mcp-position';

const contextSchema = toolCredentialReleaseSchema.pick({ requestId: true, permitId: true,
  userId: true, assistantId: true, computerId: true, computerGeneration: true,
  conversationId: true, turnId: true, threadId: true, serverId: true, toolName: true,
  argumentsDigest: true, purpose: true });
const savedContextSchema = contextSchema.strip();
/** Keep only the fields the broker will compare with the authorised request. */
export function credentialBrokerContext(release: PersonalCredentialRelease) {
  return savedContextSchema.parse(release);
}

type PersonalPreparedRelease = PreparedCredentialRelease & {
  release: PersonalCredentialRelease;
};
type Access = { deadline: number; checkAccess: () => Promise<void> };
type Custody = Pick<ReturnType<typeof connectionCustody>, 'readAccessMaterial'>;
/** Stop the request without disclosing account details. */
function refuse(): never {
  throw new Error('Release unavailable');
}

/** Prevent the personal broker from using a company credential. */
function personalEvidence(evidence: Awaited<ReturnType<typeof credentialReleaseEvidence>>) {
  if ('company' in evidence) {
    refuse();
  }
  return evidence;
}

/** Refuse a release unless the saved decision matches this member and request. */
async function binding(store: EventStore, silo: string,
  context: ReturnType<typeof contextSchema.safeParse>) {
  if (!context.success) {
    refuse();
  }
  const rows = await history(store, `decision-${context.data.requestId}`, silo,
    performance.now() + 10_000);
  const release = decisionRecordedDataSchema.parse(rows[0]?.event.data).release;
  if (!release || release.ownerKind !== CredentialOwner.Personal ||
      release.ownerId !== context.data.userId) {
    refuse();
  }
  const expected = credentialBrokerContext(release);
  if (!isDeepStrictEqual(context.data, expected)) {
    refuse();
  }
  return release;
}

/** Keep one request private. The caller supplies authenticated context and live dispatch checks. */
export function credentialBroker(store: EventStore, db: Pick<Db, 'lock'>, custody: Custody,
  silo: string, decisionId: string, raw: ReturnType<typeof credentialBrokerContext>, loadConfiguration: OAuthConfigurationLoader,
  prepareAccess: () => Promise<Access>, sendAccess: (material: string) => Promise<void>) {
  let used = false;
  let prepared: PersonalPreparedRelease | undefined;
  // Copy before any wait, so caller mutation cannot replace the authenticated request.
  const context = contextSchema.safeParse(raw);
  /** Hold the profile lock while sending once or recovering the original receipt. */
  async function execute(recover: boolean) {
    let permission: Promise<Access> | undefined;
    let refusal: MemberAccessRefused | undefined;
    /** Remember a membership refusal so a later failure cannot obscure it. */
    async function decide() {
      try {
        const access = await prepareAccess();
        /** Preserve a permission change during the final checks. */
        async function checkAccess() {
          try {
            await access.checkAccess();
          } catch (error) {
            if (error instanceof MemberAccessRefused) {
              refusal = error;
            }
            throw error;
          }
        }
        return { deadline: access.deadline, checkAccess };
      } catch (error) {
        if (error instanceof MemberAccessRefused) {
          refusal = error;
        }
        throw error;
      }
    }
    /** Share the permission decision across all paths for this request. */
    function prepare() {
      permission ??= decide();
      return permission;
    }
    try {
      const release = prepared?.release ?? await binding(store, silo, context);
      const profile = { siloId: silo, userId: release.userId,
        serverId: release.serverId, profileId: release.profileId };
      /** Keep the credential locked until the send or receipt check finishes. */
      async function work(locked: Db) {
        if (recover) {
          return confirmCredentialRelease(store, silo, release.userId, decisionId, release,
            prepare, 'recover', loadConfiguration);
        }
        const request = { silo, decisionId, release, loadConfiguration,
          prepareAccess: prepare, sendAccess, prepared };
        return sendCurrent(store, locked, custody, request);
      }
      // Keep retirement behind the exact read and the final invocation of the callback.
      return await withConnectionStage(db, profile, work);
    } catch {
      // Hold validation, history and lock failures behind the same permission decision.
      try {
        await prepare();
      } catch {
        // Keep the typed refusal below; hide all other dependency details.
      }
      if (refusal) {
        throw refusal;
      }
      return refuse();
    }
  }
  /** Gather evidence for this request before entering the spending queue. */
  async function prepare() {
    if (used) refuse();
    const release = await binding(store, silo, context);
    const evidence = await credentialReleaseEvidence(store, silo, decisionId, release,
      loadConfiguration);
    prepared = { release, evidence };
  }
  /** Consume this broker before invoking the transport, even if it fails. */
  async function send() {
    if (used) {
      refuse();
    }
    used = true;
    await execute(false);
  }
  /** Read the original receipt without requesting a credential. */
  async function recover() {
    // Recover only evidence. Neither this result nor a restarted instance permits another send.
    return execute(true);
  }
  return { prepare, send, recover };
}

/** Supply the checked identity and callbacks for a single delivery. */
export interface CredentialSendRequest {
  /** Identify the installation that owns the saved decision. */
  silo: string;
  /** Match the decision recorded for this tool call. */
  decisionId: string;
  /** Identify the personal account and permit that were approved. */
  release: PersonalCredentialRelease;
  /** Read the operator settings used to verify a renewed sign-in. */
  loadConfiguration: OAuthConfigurationLoader;
  /** Supply live access checks with their original deadline. */
  prepareAccess: () => Promise<Access>;
  /** Send the credential once and never retain it after the call. */
  sendAccess: (material: string) => Promise<void>;
  /** Reuse evidence prepared for this exact request before queuing. */
  prepared?: PreparedCredentialRelease | undefined;
}

/** Save the release audit and recheck access before passing the secret to the caller. */
async function sendCurrent(store: EventStore, locked: Db, custody: Custody,
  request: CredentialSendRequest) {
  const { silo, release, prepareAccess, sendAccess } = request;
  const profile = { siloId: silo, userId: release.userId,
    serverId: release.serverId, profileId: release.profileId };
  const evidence = await readSendEvidence(store, request);
  const saved = evidence.profile;
  const activation = saved.activation;
  const stage: ConnectionStage = { ...profile, connectionId: activation.connectionId,
    purpose: 'personal', generation: activation.generation,
    endpointDigest: activation.endpointDigest, operationId: activation.operationId,
    expectedSequence: activation.expectedSequence, appendUntil: activation.appendUntil };
  const identity = { reference: saved.secretRef.slice('secret:'.length),
    uid: activation.uid, resourceVersion: activation.resourceVersion };
  const until = performance.now() + Math.min(maximumReleaseLifetimeMs,
    release.expiresAt - Date.now());
  let material: string | undefined;
  /** Drop the private reference on timeout and after invoking the transport. */
  function discard() {
    material = undefined;
  }
  const timer = setTimeout(discard, Math.max(0, until - performance.now()));
  try {
    let access: Access | undefined;
    /** Keep the same access deadline for the receipt and the final send. */
    async function prepare() {
      const current = await prepareAccess();
      const deadline = Math.min(current.deadline, store.clock.now() + 2000, until);
      access = { ...current, deadline };
      return access;
    }
    const prepared = { release, evidence };
    const accessCheck = await prepare();
    const receipt = await confirmPreparedCredentialRelease(store, silo, prepared,
      accessCheck, 'claim');
    evidence.positions.set(`credential-${release.requestId}`, receipt.sequence);
    if (!access) {
      refuse();
    }
    // Save the release audit before reading any material, even if custody later fails.
    const format = activation.reason === 'oauth_confirmed' ? 'oauth' : 'bearer';
    material = await custody.readAccessMaterial(stage, identity, format);
    if (material === undefined || performance.now() >= until) {
      refuse();
    }
    await access.checkAccess();
    if (!await evidence.oauth.configurationCurrent()) {
      refuse();
    }
    for (const [subject, position] of evidence.positions) {
      await requireTrackedPosition(store, silo, subject, position, release.serverId,
        access.deadline);
    }
    // Check the session that owns the lock, not a different pooled connection.
    const queryOptions = { deadline: access.deadline };
    await locked.query('SELECT 1', [], queryOptions);
    if (material === undefined || store.clock.now() >= access.deadline ||
        Date.now() >= Math.min(release.expiresAt, evidence.expiresAt)) {
      refuse();
    }
    // Burn before invoking the callback. Drop our reference before waiting for its result.
    try {
      const pending = sendAccess(material);
      discard();
      await pending;
    } catch {
      // Hide transport errors even if the callback happens to use an access-error type.
      refuse();
    }
    return undefined;
  } finally {
    clearTimeout(timer);
    discard();
  }
}

/** Reject expired accounts and any request that already has a release receipt. */
async function readSendEvidence(store: EventStore, request: CredentialSendRequest) {
  const { silo, decisionId, release, loadConfiguration } = request;
  const checked = request.prepared?.evidence ?? await credentialReleaseEvidence(store,
    silo, decisionId, release, loadConfiguration);
  const evidence = personalEvidence(checked);
  if (!evidence.oauth || evidence.receipts.length !== 0 ||
      !Number.isFinite(evidence.expiresAt) || Date.now() >= evidence.expiresAt) {
    refuse();
  }
  return { ...evidence, oauth: evidence.oauth };
}
