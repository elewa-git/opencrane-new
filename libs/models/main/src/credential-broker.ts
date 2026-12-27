/** @file Send a personal credential once after verifying the decision and saving its audit. */

import { isDeepStrictEqual } from 'node:util';

import { requireTrackedPositions } from '@opencrane/authz-tools';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ActivationReason } from '@opencrane/events-connections/accounts';
import { decisionRecordedDataSchema } from '@opencrane/events-decisions/recorded';
import { toolCredentialReleaseSchema } from '@opencrane/events-tools-credentials/release';
import type { PersonalCredentialRelease } from '@opencrane/events-tools-credentials/types';
import {
  CredentialOwner, maximumReleaseLifetimeMs,
} from '@opencrane/events-tools-credentials/values';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import type { Db } from '@opencrane/projections/db';
import type { ConnectionStage } from '@opencrane/secrets/connection-custody-stage';
import { withConnectionStage } from '@opencrane/secrets/connection-stage-lock';
import { refuse } from '@opencrane/tools-credentials-release/refusal';

import {
  confirmCredentialRelease, confirmPreparedCredentialRelease, credentialAccessMs,
  credentialReleaseEvidence, monitorCredentialAccess, ReleaseAction,
} from './credential-release.ts';
import type {
  CredentialAccess, CredentialBrokerServices, CredentialDelivery,
  CredentialSendRequest, PrepareCredentialAccess, PreparedCredentialRelease,
} from './credential-release.types.ts';

/** Read the token format established when this personal account was verified. */
const CredentialFormat = {
  /** Read the access token saved by the OAuth sign-in. */
  OAuth: 'oauth',
  /** Read the key supplied directly by the account owner. */
  Bearer: 'bearer',
} as const;

/** Remove the saved reference prefix before matching the account to its custody record. */
const referencePrefix = 'secret:';

/** Require a personal account even if a company profile has the same name. */
const personalStage = 'personal';

/** Require the authenticated request fields only, without accepting a supplied account choice. */
const contextSchema = toolCredentialReleaseSchema.pick({ requestId: true, permitId: true,
  userId: true, assistantId: true, computerId: true, computerGeneration: true,
  conversationId: true, turnId: true, threadId: true, serverId: true, toolName: true,
  argumentsDigest: true, purpose: true });

/** Compare the same fields on a saved release, which also includes the account details. */
const savedContextSchema = contextSchema.strip();

/** Keep only the fields the broker will compare with the authorised request. */
export function credentialBrokerContext(release: PersonalCredentialRelease)
{
  return savedContextSchema.parse(release);
}

type PersonalPreparedRelease = PreparedCredentialRelease & {
  release: PersonalCredentialRelease;
};
type Custody = CredentialBrokerServices['custody'];

/** Prevent the personal broker from using a company credential. */
function personalEvidence(evidence: PreparedCredentialRelease['evidence'])
{
  if ('company' in evidence) {
    refuse();
  }
  return evidence;
}

/** Refuse a release unless the saved decision matches this member and request. */
async function binding(store: EventStore, silo: string,
  context: ReturnType<typeof contextSchema.safeParse>)
{
  if (!context.success) {
    refuse();
  }
  // Read the saved decision within ten seconds, before starting the live access check.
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

/** Share one access lookup per delivery or recovery, including when the decision read fails. */
function accessForDelivery(
  prepareAccess: PrepareCredentialAccess, remember: (error: MemberAccessRefused) => void,
): PrepareCredentialAccess
{
  let permission: Promise<CredentialAccess> | undefined;

  /** Preserve refusals during both the initial lookup and the final permission check. */
  async function decide()
  {
    try {
      const access = await prepareAccess();
      return monitorCredentialAccess(access, remember);
    } catch (error) {
      if (error instanceof MemberAccessRefused)
        remember(error);
      throw error;
    }
  }

  /** Share the permission decision across all paths for this request. */
  function prepare()
  {
    permission ??= decide();
    return permission;
  }
  return prepare;
}

/** Keep one request private. The caller supplies authenticated context and live dispatch checks. */
export function credentialBroker(
  store: EventStore, silo: string, services: CredentialBrokerServices,
  raw: ReturnType<typeof credentialBrokerContext>, delivery: CredentialDelivery,
)
{
  const { db, custody, loadConfiguration } = services;
  const { decisionId, prepareAccess, sendAccess } = delivery;
  let used = false;
  let prepared: PersonalPreparedRelease | undefined;
  // Copy before any wait, so caller mutation cannot replace the authenticated request.
  const context = contextSchema.safeParse(raw);

  /** Hold the profile lock while sending once or recovering the original receipt. */
  async function execute(recover: boolean)
  {
    let refusal: MemberAccessRefused | undefined;

    /** Keep a membership refusal even when the lock fails after checking access. */
    function remember(error: MemberAccessRefused)
    {
      refusal = error;
    }

    const prepare = accessForDelivery(prepareAccess, remember);
    try {
      const release = prepared?.release ?? await binding(store, silo, context);
      const profile = { siloId: silo, userId: release.userId,
        serverId: release.serverId, profileId: release.profileId };

      /** Keep the credential locked until the send or receipt check finishes. */
      async function work(locked: Db)
      {
        if (recover) {
          const audit = { requesterId: release.userId, decisionId, release, loadConfiguration };
          return confirmCredentialRelease(store, silo, audit, prepare, ReleaseAction.Recover);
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
        // Preserve the member refusal below and hide other dependency details.
      }
      if (refusal) {
        throw refusal;
      }
      return refuse();
    }
  }

  /** Gather evidence for this request before entering the spending queue. */
  async function prepare()
  {
    if (used)
      refuse();
    const release = await binding(store, silo, context);
    const settings = { loadConfiguration };
    const evidence = await credentialReleaseEvidence(store, silo, decisionId, release, settings);
    prepared = { release, evidence };
  }

  /** Consume this broker before invoking the transport, even if it fails. */
  async function send()
  {
    if (used) {
      refuse();
    }
    used = true;
    await execute(false);
  }

  /** Read the original receipt without requesting a credential. */
  async function recover()
  {
    // Recover only evidence. Neither this result nor a restarted instance permits another send.
    return execute(true);
  }
  return { prepare, send, recover };
}

/** Save the release audit and recheck access before passing the secret to the caller. */
async function sendCurrent(store: EventStore, locked: Db, custody: Custody,
  request: CredentialSendRequest)
{
  const { silo, release, prepareAccess, sendAccess } = request;
  const profile = { siloId: silo, userId: release.userId,
    serverId: release.serverId, profileId: release.profileId };
  const evidence = await readSendEvidence(store, request);
  const saved = evidence.profile;
  const activation = saved.activation;
  const stage: ConnectionStage = { ...profile, connectionId: activation.connectionId,
    purpose: personalStage, generation: activation.generation,
    endpointDigest: activation.endpointDigest, operationId: activation.operationId,
    expectedSequence: activation.expectedSequence, appendUntil: activation.appendUntil };
  const identity = { reference: saved.secretRef.slice(referencePrefix.length),
    uid: activation.uid, resourceVersion: activation.resourceVersion };
  const expiresAt = Math.min(release.expiresAt, evidence.expiresAt);
  const lifetime = Math.min(maximumReleaseLifetimeMs, expiresAt - Date.now());
  const until = performance.now() + lifetime;
  const storeUntil = store.clock.now() + lifetime;
  let material: string | undefined;

  /** Drop the private reference on timeout and after invoking the transport. */
  function discard()
  {
    material = undefined;
  }
  const timer = setTimeout(discard, Math.max(0, until - performance.now()));
  try {
    let access: CredentialAccess | undefined;

    /** Keep the same access deadline for the receipt and the final send. */
    async function prepare()
    {
      const current = await prepareAccess();
      const accessLimit = store.clock.now() + credentialAccessMs;
      const deadline = Math.min(current.deadline, accessLimit, storeUntil);
      access = { ...current, deadline };
      return access;
    }
    const prepared = { release, evidence };
    const accessCheck = await prepare();
    const receipt = await confirmPreparedCredentialRelease(store, silo, prepared,
      accessCheck, ReleaseAction.Claim);
    evidence.positions.set(`credential-${release.requestId}`, receipt.sequence);
    if (!access) {
      refuse();
    }
    // Save the release audit before reading any material, even if custody later fails.
    const oauth = activation.reason === ActivationReason.OAuthConfirmed;
    const format = oauth ? CredentialFormat.OAuth : CredentialFormat.Bearer;
    material = await custody.readAccessMaterial(stage, identity, format);
    if (material === undefined || performance.now() >= until) {
      refuse();
    }
    await access.checkAccess();
    if (!await evidence.oauth.configurationCurrent()) {
      refuse();
    }
    await requireTrackedPositions(store, silo, evidence.positions, release.serverId, access.deadline);
    // Check the session that owns the lock, not a different pooled connection.
    const queryOptions = { deadline: access.deadline };
    await locked.query('SELECT 1', [], queryOptions);
    // Transfer only the remaining duration between the store and HTTPS clocks.
    const started = performance.now();
    const remaining = access.deadline - store.clock.now();
    const deadline = Math.min(until, started + remaining);
    if (material === undefined || !(performance.now() < deadline) || !(Date.now() < expiresAt)) {
      refuse();
    }
    // Release this reference before waiting for the transport to complete.
    try {
      const limit = { deadline, expiresAt };
      const pending = sendAccess(material, limit);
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
async function readSendEvidence(store: EventStore, request: CredentialSendRequest)
{
  const { silo, decisionId, release, loadConfiguration } = request;
  const settings = { loadConfiguration };
  const checked = request.prepared?.evidence ?? await credentialReleaseEvidence(store,
    silo, decisionId, release, settings);
  const evidence = personalEvidence(checked);
  if (!evidence.oauth || evidence.receipts.length !== 0 ||
      !Number.isFinite(evidence.expiresAt) || Date.now() >= evidence.expiresAt) {
    refuse();
  }
  return { ...evidence, oauth: evidence.oauth };
}
