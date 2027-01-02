/**
 * @file Exchange the code from a finished sign-in for the member's account credential.
 * Only the worker holding the original claim may contact the provider, and only once. The result
 * stays unconfirmed until the confirmation step checks the evidence kept in this process.
 */
import type { OAuthConfigurationLoader } from '@opencrane/tools-credentials-selection/types';
import { oauthFailureSchema } from '@opencrane/tools-accounts-oauth-start/failure';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { connectionOAuthExchangeClaimedDataSchema } from '@opencrane/events-connections/oauth';
import type { Db } from '@opencrane/projections/db';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import type { PersonalOAuthDependencies } from '@opencrane/tools-accounts/options';
import type { ConnectionStage } from '@opencrane/secrets-stages/types';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import { oauthConsentUrl } from '@opencrane/tools-accounts-oauth-start/attempt';
import { takePersonalOAuthClaim } from '@opencrane/tools-accounts-oauth-start/callback';
import { oauthProviderTransport } from '@opencrane/tools-accounts-oauth-provider/exchange';
import { verifyOAuthIdentity } from '@opencrane/tools-accounts-oauth-identity';
import { checkPersonalOAuthStart } from '@opencrane/tools-accounts-oauth-start';
import { inputSchema, sessionSchema } from '@opencrane/tools-accounts-oauth-start/request';
import type { RemoteNetwork } from '@opencrane/isolation-network-https/types';

type Custody = PersonalOAuthDependencies['custody'];
type Saved = Awaited<ReturnType<typeof checkPersonalOAuthStart>>;
type Evidence = { session: unknown; input: unknown; saved: Saved;
  claimed: StoredEvent; resultStage: ConnectionStage;
  identity: NonNullable<Awaited<ReturnType<Custody['recover']>>['identity']> };
const evidence = new WeakMap<object, Evidence>();

/** Accept only the original live result. Copies and event readback cannot confirm an account. */
export function personalOAuthEvidence(value: unknown) {
  if (typeof value === 'object' && value !== null) {
    return evidence.get(value);
  }
  return undefined;
}

/** Run only from trusted live orchestration. Replay never calls this worker. */
export async function exchangePersonalOAuth(store: EventStore, binding: Binding,
  rawSession: unknown, custody: Custody, raw: unknown,
  loadConfiguration: OAuthConfigurationLoader, db: Pick<Db, 'lock'>,
  liveClaim?: unknown, network: RemoteNetwork = {}) {
  // Consume before waiting, so neither a retry nor a copied event can inherit this permission.
  const live = takePersonalOAuthClaim(liveClaim);
  try {
    const session = sessionSchema.parse(rawSession);
    const input = inputSchema.parse(raw);
    if (session.siloId !== binding.silo || session.userId !== input.userId) {
      throw new Error('OAuth exchange refused');
    }
    const profile = { ...input, siloId: session.siloId };
    const subject = `connection-${session.userId}-${input.serverId}-${input.profileId}`;
    /** Recover an earlier reply or make the single exchange allowed by a live claim. */
    async function exchange() {
      const rows = await history(store, subject, binding.silo, performance.now() + 10_000);
      const claimed = rows[1];
      if (rows.length !== 2 || claimed?.event.type !== 'connection.oauth_exchange_claimed') {
        throw new Error('OAuth exchange refused');
      }
      const sequence = claimed.sequence;
      const saved = await checkPersonalOAuthStart(store, binding, session, custody, input,
        loadConfiguration, claimed);
      const codeStage = checkedClaim(saved, claimed);
      const resultId = connectionOperationId(binding.silo, subject, `${codeStage.operationId}-result`);
      const resultStage = { ...codeStage, operationId: resultId, attemptId: resultId,
        expectedSequence: claimed.sequence };
      const material = await readMaterial(custody, saved, claimed, codeStage);
      const recovered = await custody.recover(resultStage);
      if (recovered.status === 'recovered' && recovered.identity) {
        return { saved, claimed, resultStage, identity: recovered.identity };
      }
      const data = connectionOAuthExchangeClaimedDataSchema.parse(claimed.event.data);
      if (!live || live.claimId !== claimed.event.id || live.sequence !== sequence ||
          live.workerId !== data.workerId) {
        throw new Error('OAuth exchange refused');
      }
      const configuration = { tokenEndpoint: saved.configuration.tokenEndpoint,
        clientId: saved.configuration.clientId, redirectUri: saved.configuration.redirectUri };
      const send = oauthProviderTransport(configuration, network);
      await saved.checkCurrent(sequence);
      if (!await custody.claimSend(codeStage)) {
        throw new Error('OAuth send already attempted');
      }
      // Recheck after the durable marker's flush, before any provider bytes can leave.
      await saved.checkCurrent(sequence);
      /** Recheck permission after the provider address has been resolved. */
      async function checkBeforeSend() {
        await saved.checkCurrent(sequence);
      }
      const reply = await send(material, new AbortController().signal, checkBeforeSend);
      await saved.checkCurrent(sequence);
      const staged = await custody.stage(resultStage, reply.toString('utf8'));
      if (!staged.identity || !['staged', 'recovered'].includes(staged.status)) {
        throw new Error('OAuth result unavailable');
      }
      return { saved, claimed, resultStage, identity: staged.identity };
    }
    const result = await withConnectionStage(db, profile, exchange);
    const prepared = result.saved.prepared;
    const attemptContents = await custody.readAttempt(prepared.stage, prepared.identity);
    if (attemptContents === undefined) {
      throw new Error('OAuth attempt unavailable');
    }
    const contents = await custody.readAttempt(result.resultStage, result.identity);
    if (contents === undefined) {
      throw new Error('OAuth result unavailable');
    }
    const verified = await verifyOAuthIdentity(result.saved.configuration,
      contents, attemptContents);
    await result.saved.checkCurrent(result.claimed.sequence);
    if (verified && Date.now() >= verified.expiresAt) {
      throw new Error('OAuth identity expired');
    }
    const checked = { ...result, session, input };
    return unconfirmedResult(checked, verified);
  } catch (error) {
    // Keep provider replies, custody failures and their causes out of returned status.
    return oauthFailureSchema.parse(error);
  }
}

/** Keep the private evidence attached to this exact verified result. */
function unconfirmedResult(checked: Evidence,
  verified: Awaited<ReturnType<typeof verifyOAuthIdentity>>) {
  const verifiedIdentity = Object.freeze(verified?.identity);
  const fields = { status: 'unconfirmed' as const,
    changeRef: checked.resultStage.operationId, sequence: checked.claimed.sequence,
    reference: checked.identity.reference, verifiedIdentity };
  const receipt = Object.freeze(fields);
  if (verified) {
    evidence.set(receipt, checked);
  }
  return receipt;
}

/** Reject a claim for another attempt, account or requester. */
function checkedClaim(saved: Saved, claimed: StoredEvent) {
  const original = saved.prepared.stage;
  const operationId = connectionOperationId(original.siloId, saved.event.subject,
    `${original.operationId}-exchange`);
  const stage = { ...original, operationId, attemptId: operationId,
    expectedSequence: saved.original!.sequence };
  const event = claimed.event;
  const data = connectionOAuthExchangeClaimedDataSchema.parse(event.data);
  const expected = { ...data, userId: original.userId, serverId: original.serverId,
    connectionId: original.connectionId, profile: original.profileId,
    attemptId: original.operationId, purpose: 'consent',
    expectedSequence: saved.original!.sequence, appendUntil: original.appendUntil };
  if (event.id !== operationId || event.commandId !== operationId ||
      event.subject !== saved.event.subject || event.silo !== original.siloId ||
      event.source !== 'opencrane-server' || !isDeepStrictEqual(event.principal, saved.event.principal) ||
      !isDeepStrictEqual(data, expected)) {
    throw new Error('OAuth claim changed');
  }
  return stage;
}

/** Load the code and verifier only for the matching saved attempt. */
async function readMaterial(custody: Custody, saved: Saved, claimed: StoredEvent,
  codeStage: ReturnType<typeof checkedClaim>) {
  const data = connectionOAuthExchangeClaimedDataSchema.parse(claimed.event.data);
  const identity = { reference: data.secretRef.slice('secret:'.length), uid: data.uid,
    resourceVersion: data.resourceVersion };
  const codeContents = await custody.readAttempt(codeStage, identity);
  const attemptContents = await custody.readAttempt(saved.prepared.stage, saved.prepared.identity);
  if (codeContents === undefined || attemptContents === undefined) {
    throw new Error('OAuth material unavailable');
  }
  oauthConsentUrl(saved.configuration, saved.prepared, attemptContents);
  const code = z.strictObject({ code: z.string() }).parse(JSON.parse(codeContents));
  const attempt = z.object({ verifier: z.string() }).parse(JSON.parse(attemptContents));
  return { code: code.code, verifier: attempt.verifier };
}
