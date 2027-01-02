/** @file Save company bearer references and check the order and identity of each generation. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz/client';
import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { CompanyProfileStatus } from '@opencrane/events-connections/profiles';
import { AccountEventType, ActivationReason,
  companyConnectionCreatedDataSchema, companyConnectionRefreshedDataSchema,
  companyConnectionVerifiedDataSchema }
  from '@opencrane/events-connections/accounts';
import type { Db } from '@opencrane/projections/db';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { foldCompanyOptIn } from './company-opt-in-fold.ts';
import type { connectionCustody } from '@opencrane/secrets/connection-custody';
import type { CompanyConnectionStage } from '@opencrane/secrets-stages/types';
import { connectionServer } from '@opencrane/tools-credentials-registration/server';
import { withConnectionStage } from '@opencrane/secrets-connections-staging/lock';
import { activeMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';

const id = recordIdSchema;
const createSchema = z.strictObject({
  serverId: id, connectionId: id, profileId: id, changeRef: id,
  registrationRevision: z.int().positive(), optInRevision: z.int().positive(),
  expectedSequence: z.literal(0), appendUntil: z.int().positive(),
});
const rotateSchema = createSchema.extend({ action: z.literal('rotate'),
  expectedSequence: z.int().positive(), expectedGeneration: z.int().positive() });
const inputSchema = z.union([createSchema, rotateSchema]);
const savedSchema = z.union([companyConnectionCreatedDataSchema,
  companyConnectionRefreshedDataSchema, companyConnectionVerifiedDataSchema]);
type Input = z.infer<typeof inputSchema>;
type Saved = z.infer<typeof savedSchema>;
type Custody = Pick<ReturnType<typeof connectionCustody>, 'stage'>;
/** Keep the company account stream separate from personal connections on this server. */
function subjectFor(serverId: string, profileId: string) {
  // Reserve a typed owner key which cannot be a personal member identifier.
  return `connection-company:${serverId}:${profileId}`;
}

/** Rebuild silo ownership and custody metadata without granting account use. */
export function foldCompanyConnection(rows: StoredEvent[]): {
  status: typeof CompanyProfileStatus[keyof typeof CompanyProfileStatus];
  sequence: number;
  data?: Saved;
} {
  const sequence = rows.at(-1)?.sequence ?? 0;
  let previous: Saved | undefined;
  let previousSequence = 0;
  for (const row of rows) {
    const parsed = savedSchema.safeParse(row.event.data);
    if (!parsed.success || row.sequence <= previousSequence) {
      return { status: CompanyProfileStatus.Unavailable, sequence };
    }
    const data = parsed.data;
    const subject = subjectFor(data.serverId, data.profile);
    const operationId = connectionOperationId(data.siloId, subject, row.event.commandId ?? '');
    if (!validRecord(row, data, subject, operationId) ||
        data.activation.expectedSequence !== previousSequence ||
        !validReplacement(previous, data)) {
      return { status: CompanyProfileStatus.Unavailable, sequence };
    }
    previous = data;
    previousSequence = row.sequence;
  }
  if (!previous) {
    return { status: CompanyProfileStatus.Unavailable, sequence };
  }
  const status = previous.activation.reason === ActivationReason.OAuthConfirmed
    ? CompanyProfileStatus.Verified : CompanyProfileStatus.SavedUnverified;
  return { status, sequence, data: previous };
}
/** Accept only the next activation for the original installation and custodian. */
function validReplacement(previous: Saved | undefined, data: Saved) {
  if (!previous) {
    return data.activation.reason === ActivationReason.BearerCreate ||
      data.activation.reason === ActivationReason.OAuthConfirmed;
  }
  const old = previous.activation;
  const next = data.activation;
  return next.reason === ActivationReason.BearerRotation && next.generation === old.generation + 1 &&
    data.siloId === previous.siloId && data.custodianId === previous.custodianId &&
    data.serverId === previous.serverId && data.profile === previous.profile &&
    data.secretRef !== previous.secretRef && next.connectionId === old.connectionId &&
    next.endpointDigest === old.endpointDigest &&
    next.registrationRevision === old.registrationRevision && next.optInRevision === old.optInRevision;
}
/** Check that Server recorded this operation for the same custodian, silo and account. */
function validRecord(row: StoredEvent, data: Saved, subject: string, operationId: string) {
  const event = row.event;
  const expectedType = data.activation.reason === ActivationReason.BearerRotation
    ? AccountEventType.Refreshed : AccountEventType.Created;
  return event.type === expectedType && event.silo === data.siloId &&
    event.subject === subject && event.source === 'opencrane-server' &&
    event.principal?.kind === 'human' && event.principal.id === data.custodianId &&
    data.activation.changedBy === data.custodianId && id.safeParse(event.commandId).success &&
    event.id === operationId && data.activation.operationId === operationId;
}

/** Stage privately, then save one reference after current admin and installation checks. */
export async function saveCompanyBearerConnection(store: EventStore, binding: Binding,
  custodianId: string, custody: Custody, raw: unknown, material: string, db: Pick<Db, 'lock'>) {
  try {
    const input = prepareInput(raw, material, custodianId, binding.silo);
    /** Hold the profile lock while checking access and recording the credential reference. */
    async function save() {
      return saveLocked(store, binding, custodianId, custody, input, material);
    }
    if (!input) {
      // Check permission even when invalid input cannot identify a profile to lock.
      return await save();
    }
    const profile = { siloId: binding.silo, ownerKind: 'company' as const,
      serverId: input.serverId, profileId: input.profileId };
    return await withConnectionStage(db, profile, save);
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw error;
    }
    // Hide dependency messages and parser input because they may contain private material.
    // eslint-disable-next-line preserve-caught-error -- Dependency causes may contain credentials.
    throw new Error('Company connection unavailable');
  }
}
/** Reject malformed account settings before any attempt to store the supplied bearer token. */
function prepareInput(raw: unknown, material: string, custodianId: string, silo: string) {
  try {
    const input = inputSchema.parse(raw);
    if (!id.safeParse(custodianId).success || !id.safeParse(silo).success ||
        typeof material !== 'string' || Buffer.byteLength(material) === 0 ||
        Buffer.byteLength(material) > 8192) {
      return null;
    }
    return input;
  } catch {
    return null;
  }
}
/** Keep a history failure private until the caller’s administrator access is checked. */
async function prepare(store: EventStore, silo: string, input: Input) {
  try {
    return await prepareHistory(store, silo, input);
  } catch {
    return null;
  }
}
/** Read the installation and opt-in revisions before starting the short access check. */
async function prepareHistory(store: EventStore, silo: string, input: Input) {
  const deadline = performance.now() + 10_000;
  const subject = subjectFor(input.serverId, input.profileId);
  const rows = await history(store, subject, silo, deadline);
  const serverSubject = `mcp-${input.serverId}`;
  const serverRows = await history(store, serverSubject, silo, deadline);
  const server = connectionServer(serverRows, input.connectionId, 'company');
  const optInSubject = `connection-company-${input.serverId}`;
  const choices = await history(store, optInSubject, silo, deadline);
  const installation = { silo, serverId: input.serverId, connectionId: input.connectionId,
    registrationRevision: input.registrationRevision };
  const optIn = foldCompanyOptIn(choices, installation);
  if (!server.available || !server.endpointDigest ||
      server.registrationRevision !== input.registrationRevision ||
      !optIn.enabled || optIn.sequence !== input.optInRevision) {
    throw new Error('Company connection unavailable');
  }
  return { rows, subject, serverSubject, server, optInSubject,
    endpointDigest: server.endpointDigest };
}
/** Recover a previous save or stage a new generation against the checked account history. */
async function prepareSave(custody: Custody, input: Input, material: string,
  silo: string, custodianId: string, prepared: Awaited<ReturnType<typeof prepareHistory>>) {
  const { rows, subject, endpointDigest, server } = prepared;
  const expiresAt = server.expiresAt;
  const operationId = connectionOperationId(silo, subject, input.changeRef);
  /** Find the original command so a retry cannot create a second generation. */
  function matchesOperation(row: StoredEvent) {
    return row.event.id === operationId;
  }
  const original = rows.find(matchesOperation);
  const preceding = original ? rows.slice(0, rows.indexOf(original)) : rows;
  const previous = foldCompanyConnection(preceding);
  const generation = 'expectedGeneration' in input ? input.expectedGeneration + 1 : 1;
  if (rows.length > 0 && foldCompanyConnection(rows).status !== CompanyProfileStatus.SavedUnverified) {
    throw new Error('Company connection conflict');
  }
  requirePrevious(previous, input, custodianId);
  if (!original && Date.now() >= Math.min(input.appendUntil, expiresAt)) {
    throw new Error('Company connection expired');
  }
  requireInstallation(previous.data, input, endpointDigest);
  const stage: CompanyConnectionStage = { siloId: silo, custodianId,
    ownerKind: 'company', purpose: 'company', serverId: input.serverId,
    connectionId: input.connectionId, profileId: input.profileId, generation,
    endpointDigest, operationId, expectedSequence: input.expectedSequence,
    appendUntil: input.appendUntil,
    registrationRevision: input.registrationRevision, optInRevision: input.optInRevision };
  const data = await stageCompanyData(custody, stage, material);
  if (!validReplacement(previous.data, data)) {
    throw new Error('Company connection conflict');
  }
  const type = generation === 1 ? AccountEventType.Created : AccountEventType.Refreshed;
  const event = serverEvent({ ...envelope(silo, subject, type, data, operationId),
    commandId: input.changeRef,
    principal: { kind: 'human' as const, id: custodianId } });
  return { event, original, data };
}
/** Reject a rotation of a different generation or an account held by another custodian. */
function requirePrevious(previous: ReturnType<typeof foldCompanyConnection>,
  input: Input, custodianId: string) {
  if (previous.sequence !== input.expectedSequence) {
    throw new Error('Company connection conflict');
  }
  if ('expectedGeneration' in input && (!previous.data ||
      previous.status !== CompanyProfileStatus.SavedUnverified || previous.data.custodianId !== custodianId ||
      previous.data.activation.generation !== input.expectedGeneration)) {
    throw new Error('Company connection conflict');
  }
}
/** Refuse a replacement after the installation or its registered destination changes. */
function requireInstallation(previous: Saved | undefined, input: Input, endpointDigest: string) {
  const old = previous?.activation;
  if (old && (old.connectionId !== input.connectionId ||
      old.registrationRevision !== input.registrationRevision ||
      old.optInRevision !== input.optInRevision || old.endpointDigest !== endpointDigest)) {
    throw new Error('Company connection conflict');
  }
}
/** Obtain the private store’s receipt and leave the bearer token out of the event. */
async function stageCompanyData(custody: Custody, stage: CompanyConnectionStage,
  material: string) {
  const result = await custody.stage(stage, material);
  if (!['staged', 'recovered'].includes(result.status) || !result.identity) {
    throw new Error('Company connection custody unavailable');
  }
  const identity = result.identity;
  const payload = { siloId: stage.siloId, custodianId: stage.custodianId, serverId: stage.serverId,
    profile: stage.profileId, secretRef: `secret:${identity.reference}`,
    activation: { connectionId: stage.connectionId, ownerKind: 'company', purpose: 'company',
      generation: stage.generation, uid: identity.uid, resourceVersion: identity.resourceVersion,
      endpointDigest: stage.endpointDigest, operationId: stage.operationId,
      changedBy: stage.custodianId, expectedSequence: stage.expectedSequence,
      appendUntil: stage.appendUntil,
      reason: stage.generation === 1 ? ActivationReason.BearerCreate : ActivationReason.BearerRotation,
      registrationRevision: stage.registrationRevision, optInRevision: stage.optInRevision } };
  return savedSchema.parse(payload);
}
/** Check the administrator and append one change while the caller holds the profile lock. */
async function saveLocked(store: EventStore, binding: Binding, custodianId: string,
  custody: Custody, input: Input | null, material: string) {
  const prepared = input ? await prepare(store, binding.silo, input) : null;
  const membership = await currentMembership(store, binding.silo, custodianId,
    undefined, performance.now() + 10_000);
  const options = { requiredRole: 'admin' as const, membership };
  await activeMember(store, binding, custodianId, options);
  // Report a permission refusal before any validation or history failure.
  if (!input || !prepared) {
    throw new Error('Company connection unavailable');
  }
  const { subject, serverSubject, optInSubject, server } = prepared;
  const { optInRevision, appendUntil } = input;
  const { event, original, data } = await prepareSave(custody, input, material,
    binding.silo, custodianId, prepared);
  // Recheck the membership positions used for admission after staging, without asking IAM again.
  const fresh = await ownershipWriteAccess(store, membership.positions);
  /** Recheck membership and the installation immediately before publication. */
  async function checkAccess() {
    await fresh();
    const serverPosition = await store.head(serverSubject, fresh.deadline);
    const optInPosition = await store.head(optInSubject, fresh.deadline);
    if (serverPosition !== server.sequence || optInPosition !== optInRevision ||
        Date.now() >= server.expiresAt || (!original && Date.now() >= appendUntil)) {
      throw new Error('Company connection changed');
    }
  }
  await checkAccess();
  if (original) {
    if (!isDeepStrictEqual(original.event.data, data)) {
      throw new Error('Company connection conflict');
    }
    return receipt(original);
  }
  const deadline = Math.min(fresh.deadline,
    performance.now() + Math.min(appendUntil, server.expiresAt) - Date.now());
  const command = { event, expectedSequence: input.expectedSequence, checkAccess,
    historyChecked: true as const, deadline };
  const appended = await store.append(command);
  if (appended.status !== 'appended') {
    throw new Error('Company connection append unconfirmed');
  }
  const saved = await history(store, subject, binding.silo, performance.now() + 10_000);
  if (foldCompanyConnection(saved).status !== CompanyProfileStatus.SavedUnverified ||
      !isDeepStrictEqual(saved.at(-1)?.event.data, data)) {
    throw new Error('Company connection append unconfirmed');
  }
  return receipt(saved.at(-1)!);
}
/** Return the unverified generation and change reference without disclosing the credential. */
function receipt(row: StoredEvent) {
  const generation = savedSchema.parse(row.event.data).activation.generation;
  return { status: CompanyProfileStatus.SavedUnverified, sequence: row.sequence,
    generation, changeRef: row.event.commandId } as const;
}
