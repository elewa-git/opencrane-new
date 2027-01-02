/**
 * @file Send one renewal request to the provider and check that the reply is for the same account.
 * A restarted worker can recover a reply that was already stored, but cannot send again.
 */
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionOAuthExchangeClaimedDataSchema } from '@opencrane/events-connections/oauth';
import type { Db } from '@opencrane/projections/db';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import type { PersonalOAuthRefreshOptions, RenewalEvents } from '@opencrane/tools-accounts/options';
import type { RenewalSession } from '@opencrane/tools-accounts-oauth-context/types';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { oauthProviderTransport } from '@opencrane/tools-accounts-oauth-provider/exchange';
import { verifyOAuthIdentity } from '@opencrane/tools-accounts-oauth-identity';
import { prepareRefresh, refreshAccess, takePersonalOAuthRefreshClaim } from './oauth-refresh.ts';
import { refreshInput } from './refresh-request.schema.ts';
import type { claimPersonalOAuthRefresh } from './oauth-refresh.ts';
import { sessionSchema } from '@opencrane/tools-accounts-oauth-start/request';
import type { RemoteNetwork } from '@opencrane/isolation-network-https/types';

type Input = z.input<typeof refreshInput>;
type ClaimReceipt = Awaited<ReturnType<typeof claimPersonalOAuthRefresh>>;
type Custody = Pick<PersonalOAuthRefreshOptions['custody'],
  'readAttempt' | 'recover' | 'claimSend' | 'stage' | 'readRefreshMaterial'>;
type Evidence = { prepared: Awaited<ReturnType<typeof prepareRefresh>>;
  claimed: StoredEvent; generation: ConnectionStage; resultStage: ConnectionStage;
  contents: string; expiresAt: number };
const evidence = new WeakMap<object, Evidence>();

/** Retrieve evidence only for the original verified reply. */
export function refreshSaveEvidence(result: object) {
  return evidence.get(result);
}

/** Keep the verified reply private to the account worker. */
function verifiedResult(result: Evidence) {
  const verified = { status: 'verified' as const, sequence: result.claimed.sequence,
    callsAvailable: false as const };
  evidence.set(verified, result);
  return verified;
}

/** Send only from the live claim. Restart can recover private bytes, never send again. */
export async function exchangePersonalOAuthRefresh(store: RenewalEvents, binding: Binding,
  rawSession: RenewalSession, custody: Custody, raw: Input,
  loadConfiguration: OAuthConfigurationLoader, db: Pick<Db, 'lock'>,
  liveClaim?: ClaimReceipt, network: RemoteNetwork = {}) {
  const live = takePersonalOAuthRefreshClaim(liveClaim);
  try {
    const session = sessionSchema.parse(rawSession);
    const input = refreshInput.parse(raw);
    if (session.siloId !== binding.silo || session.userId !== input.userId) {
      throw new Error('OAuth refresh refused');
    }
    const profile = { ...input, siloId: binding.silo };
    /** Check the live claim and account before allowing a provider request. */
    async function prepareExchange() {
      const prepared = await prepareRefresh(store, binding, session, input, loadConfiguration);
      const claimed = prepared.state.refreshClaim;
      if (!claimed) {
        throw new Error('OAuth refresh claim unavailable');
      }
      const claim = connectionOAuthExchangeClaimedDataSchema.parse(claimed.event.data);
      const generation = refreshGenerationStage(prepared, binding.silo);
      const refreshToken = await readRefreshToken(custody, prepared, generation);
      const operationId = connectionOperationId(binding.silo, prepared.subject,
        `${claimed.event.id}-result`);
      const resultStage = { ...generation, generation: 1, operationId, attemptId: operationId,
        attemptDigest: oauthConfigurationDigest(prepared.configuration),
        expectedSequence: claimed.sequence, appendUntil: claim.appendUntil };
      /** Check permission again immediately before sending. */
      async function checkCurrent() {
        const checked = await refreshAccess(store, binding, prepared, loadConfiguration);
        await checked.checkAccess();
        if (Date.now() >= claim.appendUntil) {
          throw new Error('OAuth refresh expired');
        }
      }
      const result = await custody.recover(resultStage);
      await checkCurrent();
      const sendRequired = result.status !== 'recovered' || !result.identity;
      if (sendRequired) {
        if (!live || live.claimId !== claimed.event.id || live.sequence !== claimed.sequence ||
            live.workerId !== claim.workerId || !await custody.claimSend(resultStage)) {
          throw new Error('OAuth refresh send unavailable');
        }
        await checkCurrent();
      }
      return { prepared, claimed, generation, resultStage, result, refreshToken,
        checkCurrent, sendRequired };
    }
    const context = await withConnectionStage(db, profile, prepareExchange);
    const { prepared, claimed, generation, resultStage, refreshToken, checkCurrent } = context;
    let result = context.result;
    if (context.sendRequired) {
      const configuration = { tokenEndpoint: prepared.configuration.tokenEndpoint,
        clientId: prepared.configuration.clientId,
        redirectUri: prepared.configuration.redirectUri };
      const send = oauthProviderTransport(configuration, network);
      const material = { refreshToken };
      // Wait without a database session. The saved claim permits only this provider send.
      const reply = await send(material, new AbortController().signal, checkCurrent);
      // Retain received bytes even when access changes while the provider is replying.
      result = await custody.stage(resultStage, reply.toString('utf8'));
    }
    if (!result.identity || !['staged', 'recovered'].includes(result.status)) {
      throw new Error('OAuth refresh result unavailable');
    }
    const contents = await custody.readAttempt(resultStage, result.identity);
    if (contents === undefined) {
      throw new Error('OAuth refresh result unavailable');
    }
    const expiresAt = await verifyRefreshResult(prepared, claimed, contents, refreshToken);
    await checkCurrent();
    if (Date.now() >= expiresAt) {
      throw new Error('OAuth refresh identity expired');
    }
    const refreshEvidence: Evidence = {
      prepared, claimed, generation, resultStage, contents, expiresAt,
    };
    return verifiedResult(refreshEvidence);
  } catch {
    // Discard private provider and custody failures, including attached causes.
    return { status: 'unknown' as const };
  }
}

/** Read only the private credential for this saved generation. */
async function readRefreshToken(custody: Custody, prepared: Evidence['prepared'],
  generation: ConnectionStage) {
  const { activation, saved } = prepared;
  const identity = { reference: saved.secretRef.slice('secret:'.length),
    uid: activation.uid, resourceVersion: activation.resourceVersion };
  const refreshToken = await custody.readRefreshMaterial(generation, identity);
  if (!refreshToken) {
    throw new Error('OAuth refresh material unavailable');
  }
  return refreshToken;
}

/** Match the private copy to the original account activation. */
function refreshGenerationStage(prepared: Evidence['prepared'], siloId: string): ConnectionStage {
  const { input, activation } = prepared;
  return { siloId, userId: input.userId, serverId: input.serverId,
    connectionId: input.connectionId, profileId: input.profileId, purpose: 'personal',
    generation: activation.generation, endpointDigest: activation.endpointDigest,
    operationId: activation.operationId, expectedSequence: activation.expectedSequence,
    appendUntil: activation.appendUntil };
}

/** Verify the provider reply against the original account. */
export async function verifyRefreshResult(
  prepared: Pick<Awaited<ReturnType<typeof prepareRefresh>>, 'configuration' | 'activation'>,
  claimed: StoredEvent, contents: string, previousRefresh: string) {
  const verified = await verifyOAuthIdentity(prepared.configuration, contents);
  const account = prepared.activation.account;
  if (!verified || verified.identity.issuer !== account.issuer ||
      verified.identity.subject !== account.subject) {
    throw new Error('OAuth refresh identity unavailable');
  }
  const schema = z.object({ refresh_token: z.string().regex(/^[\x21-\x7e]{1,4096}$/u),
    expires_in: z.int().positive().max(86_400), scope: z.string().max(4096) });
  const reply = schema.parse(JSON.parse(contents));
  const scopes = reply.scope === '' ? [] : reply.scope.split(' ');
  if (reply.refresh_token === previousRefresh || !isDeepStrictEqual(scopes, account.scopes)) {
    throw new Error('OAuth refresh replacement refused');
  }
  // Count from the saved claim so recovery cannot extend the provider's lifetime.
  const expiresAt = Date.parse(claimed.event.time) + reply.expires_in * 1000;
  return Math.min(expiresAt, verified.expiresAt);
}
