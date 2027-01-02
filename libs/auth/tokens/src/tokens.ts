/** @file Sign and verify short-lived passes for computers, turns and service requests. */
import { algorithm, signatureUse } from '@opencrane/auth-workloads/public-keys';
import { memoryContextLifetimeMs } from '@opencrane/events-memory-catalogue';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { egressDestinationSchema } from '@opencrane/events-egress';
import { optionalProviderTurnBindingSchema } from '@opencrane/events-models-providers/turn-binding';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import { readFile } from 'node:fs/promises';
import { createPublicKey, randomUUID } from 'node:crypto';
import { createLocalJWKSet, exportJWK, importPKCS8, importSPKI, jwtVerify, SignJWT, type JSONWebKeySet, type JWTPayload } from 'jose';

/** Limit the account selections signed into one turn pass. */
export const maximumPersonalSelections = 20;

const selectionRevision = z.int();
const personalSelectionSchema = z.object({ serverId: recordIdSchema,
  profileId: recordIdSchema,
  selectionRevision: selectionRevision.positive() });
const selectionList = z.array(personalSelectionSchema);
const personalSelectionsSchema = selectionList.max(maximumPersonalSelections);

const turnClaimsSchema = optionalProviderTurnBindingSchema.safeExtend({
  useChatGptPlan: z.literal(true).optional(),
  sharingClass: z.literal('shared_only').optional(),
  personalSelections: personalSelectionsSchema.optional(),
});
/** Bind the member’s selected account and its revision to the requesting turn. */
export type PersonalTurnSelection = NonNullable<z.infer<typeof turnClaimsSchema>['personalSelections']>[number];

/** Distinguish a computer pass from a turn pass when checking signed claims. */
export const TokenType = {
  /** Identify the computer that is making the call. */
  Computer: 'computer',
  /** Identify the turn for which that call is permitted. */
  Turn: 'turn',
} as const;

/** Direct a Computer pass to Agent Gateway for the current Computer generation. */
export const computerTokenAudience = 'agentgateway';
/** Identify a signed turn when checking whether a requested action may proceed. */
export const turnTokenAudience = 'decision-service';
/** Restrict a scan pass to the silo's scanner service. */
export const scannerTokenAudience = 'scanner';

/** Identify the trusted workloads allowed to request virus scans. */
export const ScannerService = {
  /** Check a file received through Server. */
  Server: 'server',
  /** Check an image before installation. */
  ImageWorker: 'image-worker',
} as const;

/** Prevent a pass issued for one kind of scan from authorising the other. */
export const ScannerPurpose = {
  /** Bind an upload scan to one file. */
  Upload: 'upload',
  /** Authorise the image check requested by the image worker. */
  Image: 'image',
} as const;

/** Bound the lifetime accepted by both the scan pass issuer and verifier. */
const scannerPassSeconds = 120;

const scannerIdentitySchema = z.strictObject({
  service: z.enum(ScannerService),
  silo: recordIdSchema,
});
const scannerRequestSchema = z.strictObject({
  purpose: z.enum(ScannerPurpose),
  requestId: z.uuid(),
});
const scannerClaimsSchema = scannerIdentitySchema.extend({
  ...scannerRequestSchema.shape,
  typ: z.literal('scanner'),
  aud: z.literal(scannerTokenAudience),
  iss: z.string(),
  jti: z.string().min(1),
  iat: z.int(),
  exp: z.int(),
});
/** Bind both signing and verification to the same scan purpose and request identifier. */
type ScannerRequest = z.infer<typeof scannerRequestSchema>;

/** Identify the workload and silo trusted to request the scan. */
type ScannerIdentity = z.infer<typeof scannerIdentitySchema>;
type ScannerServices = Partial<Record<ScannerIdentity['service'], string>>;

/** Match the requested operation to the identity fixed at service startup. */
function scannerPurpose(service: ScannerIdentity['service'])
{
  if (service === ScannerService.Server)
    return ScannerPurpose.Upload;
  return ScannerPurpose.Image;
}

const egressId = recordIdSchema;
const egressInput = egressDestinationSchema.extend({
  silo: egressId, requester: egressId, assistant: egressId, computer: egressId,
  generation: z.int().positive(), conversation: egressId, thread: egressId, turn: egressId,
  operationId: egressId, operationKind: egressId,
  operationDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  channel: z.enum(['command', 'desktop']), siloPosition: z.int().nonnegative(),
  turnExpiresAt: z.int().positive(), grantExpiresAt: z.int().positive(),
  leaseExpiresAt: z.int().positive().optional(),
});
const egressClaims = egressInput.extend({ typ: z.literal('computer-egress'),
  aud: z.literal('computer-egress'), iss: z.string(), jti: z.uuid(),
  iat: z.int(), exp: z.int() });
/** Describe the destination and channel that a Computer may use for this turn. */
export type EgressCapability = z.infer<typeof egressClaims>;

/** End access at the earliest turn, grant or desktop lease expiry. */
function egressExpiry(input: z.infer<typeof egressInput>) {
  if (input.channel === 'desktop' && input.leaseExpiresAt === undefined) {
    throw new Error('Egress capability refused');
  }
  return Math.floor(Math.min(input.turnExpiresAt, input.grantExpiresAt,
    input.leaseExpiresAt ?? Infinity) / 1000);
}
/** Limit the age and duration of a pass in seconds for its intended recipient. */
function lifetime(audience: string) {
  if (audience === scannerTokenAudience)
    return scannerPassSeconds;
  if (audience === 'computer-egress') return 60;
  if (audience === turnTokenAudience) return 120;
  return 600;
}

/** Return the signed pass to the caller and keep only its identifier in events. */
export interface IssuedToken {
  /** Identify this pass when checking whether it is still active. */
  id: string;
  /** Send the signed value only to the intended recipient. Never record it in an event. */
  value: string;
  /** Give the expiry in milliseconds since the Unix epoch. */
  expiresAt: number;
}

interface TokenOptions {
  privateKeyPath: string;
  issuer: string;
  computerTtlSeconds?: number;
  turnTtlSeconds?: number;
  now?: () => number;
  scannerIdentity?: ScannerIdentity;
}

/** Bind a turn pass to the request, assistant and model choice checked for this conversation. */
interface TurnTokenInput {
  /** Identify the organisation that owns the conversation. */
  silo: string;
  /** Restrict the pass to this conversation. */
  conversationId: string;
  /** Identify the work authorised by this pass. */
  turnId: string;
  /** Identify the member whose access must be checked. */
  requesterId: string;
  /** Name the thread that receives the result. */
  threadId: string;
  /** Select the task for which the model was chosen. */
  task: string;
  /** Name the model requested for the task. */
  model: string;
  /** Identify the assistant doing the work. */
  assistantId: string;
  /** Tie the request to a specific Computer pass when supplied. */
  computerTokenId?: string;
  /** Record each step of a delegated request, starting with the requester. */
  delegation?: string[];
  /** Limit a shared turn to context that all participants may use. */
  sharingClass?: z.infer<typeof turnClaimsSchema>['sharingClass'];
  /** Identify the chosen model connection when the organisation manages it. */
  providerId?: string | undefined;
  /** Pin the version of the saved model choice. */
  bindingSequence?: number | undefined;
  /** Request the linked ChatGPT plan when the model choice allows it. */
  useChatGptPlan?: true | undefined;
  /** Name the personal accounts and revisions selected for this turn. */
  personalSelections?: PersonalTurnSelection[] | undefined;
}

/** Public-key verification shared by the issuer and gateway decision process. */
export function tokenVerifier(jwks: JSONWebKeySet, issuer: string,
  now = /** Read the time in whole seconds, as token claims do. */
    () => Math.floor(Date.now() / 1000), scannerServices: ScannerServices = {}) {
  const keys = createLocalJWKSet(jwks);
  const trustedServices = { ...scannerServices };

  /** Check the signature, required claims and maximum lifetime for this recipient. */
  async function verifySigned(value: string, audience: string) {
    const verification = {
      issuer, audience, algorithms: [algorithm], requiredClaims: ['exp', 'iat', 'jti'],
      maxTokenAge: lifetime(audience), currentDate: new Date(now() * 1000),
    };
    const result = await jwtVerify(value, keys, verification);
    const { iat, exp } = result.payload;
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || exp! <= iat! ||
        exp! - iat! > lifetime(audience)) {
      throw new Error('Invalid token lifetime');
    }
    return result.payload;
  }

  /** Require the trusted service, silo and purpose for the exact pending scan. */
  async function verifyScanner(value: string, expected: ScannerRequest)
  {
    try {
      const request = scannerRequestSchema.parse(expected);
      const payload = await verifySigned(value, scannerTokenAudience);
      const claims = scannerClaimsSchema.parse(payload);
      if (trustedServices[claims.service] !== claims.silo ||
          claims.purpose !== scannerPurpose(claims.service) ||
          claims.purpose !== request.purpose || claims.requestId !== request.requestId) {
        throw new Error('Scanner pass refused');
      }
      return claims;
    } catch {
      // Hide tokens, untrusted claims and key errors from callers.
      throw new Error('Scanner pass refused');
    }
  }

  return {
    verifyScanner,
    /** Verify a service pass and, when supplied, the active identifier. Scans use verifyScanner. */
    async verify(value: string, audience: string, activeId?: string) {
      const payload = await verifySigned(value, audience);
      // Require the scanner's trusted mapping and exact pending request check.
      if (audience === scannerTokenAudience || payload['typ'] === 'scanner') {
        throw new Error('Scanner pass refused');
      }
      if (activeId !== undefined && payload.jti !== activeId) {
        throw new Error('Token has been rotated');
      }
      if (audience === 'computer-egress') {
        const claims = egressClaims.parse(payload);
        if (claims.exp > egressExpiry(claims)) throw new Error('Egress capability refused');
      } else if (payload['typ'] === 'computer-egress') {
        throw new Error('Egress capability refused');
      }
      return payload;
    },
  };
}

/** Restrict signed spending commands to the budget writer's administrator checks. */
export const budgetCommandAudience = 'budget-admin';

/** Accept only the service operation named by a signed command. */
export const commandAudiences = [
  budgetCommandAudience, 'chatgpt-link', 'provider-verification',
] as const;

/** Fix the audience when the issuer is built so command data cannot select another operation. */
function commandSigner(audience: typeof commandAudiences[number],
  issue: (payload: JWTPayload, audience: string, ttl: number) => Promise<IssuedToken>) {
  /** Bind this member and silo to the exact command for the 30-second handoff. */
  function signCommand(input: { silo: string; memberId: string; commandDigest: string }) {
    const { silo, memberId, commandDigest } = input;
    return issue({ typ: audience, silo, memberId, commandDigest }, audience, 30);
  }
  return signCommand;
}

/** Check the issuing service once and refuse a scan request if no identity was configured. */
function scannerSigner(identity: ScannerIdentity | undefined,
  issue: (payload: JWTPayload, audience: string, ttl: number) => Promise<IssuedToken>)
{
  let scannerIdentity: ScannerIdentity | undefined;
  try {
    if (identity !== undefined) {
      scannerIdentity = scannerIdentitySchema.parse(identity);
    }
  } catch {
    throw new Error('Scanner pass refused');
  }

  /** Sign one request only when its purpose matches the configured service. */
  return async function scanner(input: ScannerRequest)
  {
    try {
      const request = scannerRequestSchema.parse(input);
      if (!scannerIdentity || request.purpose !== scannerPurpose(scannerIdentity.service)) {
        throw new Error('Scanner pass refused');
      }
      const payload = { ...scannerIdentity, ...request, typ: 'scanner' };
      return await issue(payload, scannerTokenAudience, scannerPassSeconds);
    } catch {
      throw new Error('Scanner pass refused');
    }
  };
}

/** A malformed or absent claim must never extend a Memory pass. */
function memoryPassLifetimeMs(payload: JWTPayload): number
{
  const operation = typeof payload['operation'] === 'string' ? payload['operation'] : undefined;
  const preparing = payload['preparing'] === true;
  return memoryContextLifetimeMs(operation, preparing);
}

/** Signed short-lived credentials. Callers keep only the returned id in events. */
export async function tokenIssuer(options: TokenOptions)
{
  const scanner = scannerSigner(options.scannerIdentity, issue);
  const pem = await readFile(options.privateKeyPath, 'utf8');
  const key = await importPKCS8(pem, algorithm);
  const publicPem = createPublicKey(pem).export({ type: 'spki', format: 'pem' }).toString();
  const publicKey = await importSPKI(publicPem, algorithm);
  const jwks = { keys: [{ ...await exportJWK(publicKey), kid: 'lifecycle', alg: algorithm, use: signatureUse }] };
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));

  /** Sign the pass up to the earlier expiry and refuse one that has already expired. */
  async function issue(payload: JWTPayload, audience: string, ttl: number,
    tokenId?: string, expiryLimit = Infinity): Promise<IssuedToken> {
    const issuedAt = now();
    const id = tokenId ?? `token:${randomUUID()}`;
    const expiresAt = Math.min(issuedAt + ttl, expiryLimit);
    if (expiresAt <= issuedAt) throw new Error('Invalid token lifetime');
    const value = await new SignJWT(payload).setProtectedHeader({ alg: algorithm, kid: 'lifecycle' })
      .setIssuer(options.issuer).setAudience(audience).setJti(id)
      .setIssuedAt(issuedAt).setExpirationTime(expiresAt).sign(key);
    return { id, value, expiresAt: expiresAt * 1000 };
  }

  return {
    jwks,
    scanner,
    ...tokenVerifier(jwks, options.issuer, now),
    /** Restrict the Computer to the checked route until the earliest applicable expiry. */
    async egress(input: z.infer<typeof egressInput>) {
      const checked = egressInput.parse(input);
      const payload = { ...checked, typ: 'computer-egress' };
      return issue(payload, 'computer-egress', 60, randomUUID(), egressExpiry(checked));
    },
    /** Limit the pass without changing the claims checked by Memory on receipt. */
    memoryContext(payload: JWTPayload, expiresAt: number)
    {
      const issuedAt = Date.now() / 1000;
      const lifetimeMs = memoryPassLifetimeMs(payload);
      const expires = Math.min(expiresAt / 1000, issuedAt + lifetimeMs / 1000);
      const token = new SignJWT(payload);
      token.setProtectedHeader({ alg: algorithm, kid: 'lifecycle' });
      token.setIssuer(options.issuer);
      token.setAudience('memory-mcp');
      token.setIssuedAt(issuedAt);
      token.setExpirationTime(expires);
      return token.sign(key);
    },
    /** Bind the takeover to the current Pod, Computer generation and affected turns. */
    takeoverGate(input: { silo: string; computer: string; assistant: string;
      generation: number; podUid: string; takeoverId: string; affectedTurnIds: string[] }) {
      const payload = { ...input, typ: 'takeover-gate' };
      return issue(payload, 'takeover-gate', 30);
    },
    budget: commandSigner(budgetCommandAudience, issue),
    chatGptLink: commandSigner('chatgpt-link', issue),
    providerVerification: commandSigner('provider-verification', issue),
    /** Issue the Computer pass for one silo, assistant and running generation. */
    computer(input: { silo: string; computerId: string; assistantId: string; generation: number; tokenId?: string })
    {
      return issue({ typ: TokenType.Computer, silo: input.silo, computer: input.computerId,
        assistant: input.assistantId, generation: input.generation }, computerTokenAudience, options.computerTtlSeconds ?? 600, input.tokenId);
    },
    /** Sign the route hint with the turn. Models still checks the saved payer before dispatch. */
    async turn(input: TurnTokenInput)
    {
      const claims = { providerId: input.providerId, bindingSequence: input.bindingSequence,
        useChatGptPlan: input.useChatGptPlan,
        sharingClass: input.sharingClass, personalSelections: input.personalSelections };
      const checkedClaims = turnClaimsSchema.parse(claims);
      const configuration = sessionConfiguration({ conversation: {},
        sharingClass: checkedClaims.sharingClass, memoryEnabled: false });
      const payload = {
        ...checkedClaims, sharingClass: configuration.sharingClass, typ: TokenType.Turn, silo: input.silo,
        conversation: input.conversationId, thread: input.threadId,
        task: input.task, model: input.model, computerTokenId: input.computerTokenId,
        turn: input.turnId, requester: input.requesterId, assistant: input.assistantId,
        delegation: input.delegation ?? [input.requesterId],
      };
      return issue(payload, turnTokenAudience, options.turnTtlSeconds ?? 120);
    },
  };
}

/** Require a valid egress pass for the channel on which the request arrived. */
export async function verifyEgressCapability(verifier: ReturnType<typeof tokenVerifier>,
  value: string, channel: EgressCapability['channel']) {
  const payload = await verifier.verify(value, 'computer-egress');
  const claims = egressClaims.parse(payload);
  if (claims.channel !== channel) throw new Error('Egress capability refused');
  return claims;
}
