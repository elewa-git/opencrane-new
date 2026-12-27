import { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';
import { digestSchema, scopesSchema as scopes } from '@opencrane/events-connections/identifiers';
import type { Target } from '@opencrane/tools-accounts/options';
import { oauthRedirectUri } from '@opencrane/tools-accounts-oauth-provider/redirect';
import { sha256Hex, sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type {
  ConnectionStage, CompanyConnectionStage, CustodyStage,
} from '@opencrane/secrets-stages/types';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { connectionEndpointDigest } from '@opencrane/tools-credentials-registration/server';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { remoteEndpoint } from '@opencrane/isolation-network-addresses';
import { toolPolicyFromRows, toolPolicyExpiryMs } from '@opencrane/tools-review/choices';
import { oauthPolicyCurrent } from '@opencrane/tools-credentials-oauth/policy';

type Configuration = z.infer<typeof oauthConfigurationSchema>;
const id = recordIdSchema;
const contextSchema = z.strictObject({
  siloId: id, userId: id, serverId: id, connectionId: id, profileId: id, changeRef: id,
  sessionDigest: digestSchema, expectedSequence: z.int().nonnegative(),
  memberRevision: z.int().positive().optional(),
});
const companyContextSchema = contextSchema.omit({ userId: true }).extend({
  ownerKind: z.literal('company'), custodianId: id, memberRevision: z.int().positive(),
  registrationRevision: z.int().positive(), optInRevision: z.int().positive(),
});
type Custody = Pick<ReturnType<typeof connectionCustody>, 'prepareAttempt'>;
type Preparation<Stage extends CustodyStage> = { status: 'unknown' } | {
  status: 'prepared'; stage: Stage;
  identity: { reference: string; uid: string; resourceVersion: string };
  stateDigest: string; challenge: string; requestedScopes: string[];
};
const privateSchema = z.strictObject({
  state: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/u).optional(),
});

/** Bind the consent request to its private verifier. */
function challengeDigest(value: string) {
  const hash = createHash('sha256');
  hash.update(value);
  return hash.digest('base64url');
}
/** Use separate random values for the state, verifier and identity check. */
function privateMaterial() {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  return JSON.stringify({ state, verifier, nonce });
}
/** Refuse an address that changes when checked. */
function exactHttps(value: string) {
  const parsed = remoteEndpoint(value);
  if (parsed.href !== value) {
    throw new Error('OAuth configuration invalid');
  }
}
/** Ask only for protocol permissions and those needed by enabled, reviewed tools. */
function requiredScopes(configuration: z.infer<typeof oauthConfigurationSchema>,
  policy: ReturnType<typeof toolPolicyFromRows>) {
  const required = new Set(configuration.protocolScopes);
  for (const tool of policy.tools) {
    if (tool.mode === 'block') {
      continue;
    }
    const declared = configuration.toolScopes[tool.name];
    if (!tool.reviewed || !declared) {
      throw new Error('OAuth configuration invalid');
    }
    for (const value of declared) {
      required.add(value);
    }
  }
  const result = [...required];
  result.sort();
  return scopes.parse(result);
}

/**
 * Request permissions only for the reviewed endpoint, connection and account type. Refuse invalid
 * consent or return addresses.
 */
function reviewedOAuthScopes(configuration: z.infer<typeof oauthConfigurationSchema>,
  policy: ReturnType<typeof toolPolicyFromRows>, endpointDigest: string | undefined,
  purpose: 'personal' | 'company') {
  if (configuration.serverId !== policy.serverId || configuration.connectionId !== policy.connectionId ||
      configuration.endpointDigest !== endpointDigest ||
      !oauthPolicyCurrent(policy, configuration.policyRevision, purpose)) {
    return undefined;
  }
  try {
    exactHttps(configuration.issuer);
    exactHttps(configuration.consentEndpoint);
    oauthRedirectUri(configuration.redirectUri);
    return requiredScopes(configuration, policy);
  } catch {
    return undefined;
  }
}

/** Accept only the registered server, connection and callback with identity checks enabled. */
export function matchesOAuthSetup(settings: Configuration, target: Target, redirectUri: string):
  settings is Configuration & { tokenEndpoint: string } {
  if (!settings.tokenEndpoint) return false;
  try {
    remoteEndpoint(settings.tokenEndpoint);
  } catch {
    return false;
  }
  return settings.serverId === target.serverId && settings.connectionId === target.connectionId
    && settings.redirectUri === redirectUri && Boolean(settings.identityVerification);
}

/** Check the current registration and review without preparing credentials or contacting the provider. */
export function personalOAuthConfigured(configuration: z.infer<typeof oauthConfigurationSchema>,
  state: { policy: ReturnType<typeof toolPolicyFromRows>; registration: StoredEvent | undefined }) {
  const { policy, registration } = state;
  const endpointDigest = connectionEndpointDigest(registration);
  return policy.accountMode === 'personal' && policy.published && Boolean(policy.identityTool)
    && Date.now() < toolPolicyExpiryMs(policy.expiresAt)
    && reviewedOAuthScopes(configuration, policy, endpointDigest, 'personal') !== undefined;
}

/** Keep the account owner and membership checks tied to the right request. */
function attemptOwner(context: z.infer<typeof contextSchema> | z.infer<typeof companyContextSchema>) {
  if ('custodianId' in context) {
    return { ownerKind: 'company' as const, purpose: 'company' as const,
      custodianId: context.custodianId, registrationRevision: context.registrationRevision,
      optInRevision: context.optInRevision };
  }
  return { userId: context.userId, purpose: 'personal' as const };
}

/** Prepare custody only. The caller must supply trusted session context and loaded server history. */
export function prepareOAuthAttempt(custody: Custody, rawContext: unknown,
  rawConfiguration: unknown, rows: StoredEvent[]): Promise<Preparation<ConnectionStage>>;
export function prepareOAuthAttempt(custody: Custody, rawContext: unknown,
  rawConfiguration: unknown, rows: StoredEvent[], purpose: 'company'):
  Promise<Preparation<CompanyConnectionStage>>;
/**
 * Keep the private verifier in custody and bind the attempt to its owner and reviewed
 * permissions. Return an unknown result when preparation fails to avoid disclosing private
 * values.
 */
export async function prepareOAuthAttempt(custody: Custody, rawContext: unknown,
  rawConfiguration: unknown, rows: StoredEvent[], purpose: 'personal' | 'company' = 'personal') {
  try {
    const schema = purpose === 'company' ? companyContextSchema : contextSchema;
    const context = schema.parse(rawContext);
    const configuration = oauthConfigurationSchema.parse(rawConfiguration);
    const policy = toolPolicyFromRows(rows);
    const server = connectionServer(rows, context.connectionId, purpose);
    if (!server.available || Date.now() >= server.expiresAt || policy.silo !== context.siloId ||
        policy.serverId !== context.serverId) {
      return { status: 'unknown' as const };
    }
    const requestedScopes = reviewedOAuthScopes(configuration, policy, server.endpointDigest, purpose);
    if (!requestedScopes) return { status: 'unknown' as const };
    // Keep the reference fixed when a retry changes its target profile or server.
    let subject: string;
    if ('custodianId' in context) {
      subject = 'connection-oauth-company:';
    } else {
      subject = `connection-oauth-${context.userId}`;
    }
    const operationId = connectionOperationId(context.siloId, subject, context.changeRef);
    const attemptDigest = sha256HexOfJson([context, configuration, requestedScopes]);
    const owner = attemptOwner(context);
    const stage = { ...owner, siloId: context.siloId, serverId: context.serverId,
      connectionId: context.connectionId, profileId: context.profileId,
      generation: 1, endpointDigest: configuration.endpointDigest, operationId,
      expectedSequence: context.expectedSequence, attemptId: operationId, attemptDigest };
    const prepared = await custody.prepareAttempt(stage, privateMaterial);
    if (prepared.status !== 'prepared') {
      return { status: 'unknown' as const };
    }
    const material = privateSchema.parse(JSON.parse(prepared.contents));
    return { status: 'prepared' as const, stage: prepared.stage, identity: prepared.identity,
      stateDigest: sha256Hex(material.state), challenge: challengeDigest(material.verifier),
      requestedScopes };
  } catch {
    // Hide validation and custody errors because their values can include private material.
    return { status: 'unknown' as const };
  }
}

/** Build the private browser handoff only after the caller confirms the saved start and access. */
export function oauthConsentUrl(configuration: z.infer<typeof oauthConfigurationSchema>,
  prepared: Extract<Preparation<ConnectionStage>, { status: 'prepared' }>,
  contents: string) {
  const material = privateSchema.parse(JSON.parse(contents));
  if (sha256Hex(material.state) !== prepared.stateDigest ||
      challengeDigest(material.verifier) !== prepared.challenge) {
    throw new Error('OAuth custody unavailable');
  }
  const url = new URL(configuration.consentEndpoint);
  const parameters = { response_type: 'code', client_id: configuration.clientId,
    redirect_uri: configuration.redirectUri, scope: prepared.requestedScopes.join(' '),
    state: material.state, code_challenge: prepared.challenge, code_challenge_method: 'S256' };
  const query = new URLSearchParams(parameters);
  if (material.nonce) {
    query.set('nonce', material.nonce);
  }
  url.search = query.toString();
  return url.href;
}
