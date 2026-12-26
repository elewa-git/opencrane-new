/** @file Record the company connection, account selection and approved routine before a tool call. */

import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import { event, type natsFixture } from '@opencrane/event-store/testing';
import { routineActivationSchema, routineDefinitionSchema } from '@opencrane/events/routines';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';

import { oauthSelectionFixture } from '../../../../../../libs/models/main/test/support/oauth-selection.ts';
import { ProfileEvent } from '../../connections/profiles/receipt-examples.ts';
import { RoutineRecord, RoutineExample, routineFields } from '../../../routines/examples.ts';
import type { BrokerOccurrence, FixtureOptions } from './broker.types.ts';
import {
  ApprovalActor,
  BrokerExample,
  BrokerResult,
  BrokerTime,
  CompanyTool,
} from './examples.ts';

type StoreFixture = Awaited<ReturnType<typeof natsFixture>>;
type Selection = Awaited<ReturnType<typeof oauthSelectionFixture>>;
type SavedAccount = Awaited<ReturnType<typeof saveAccount>>;

/** Mark the original occurrence as active when its Computer has accepted the work. */
const activationAdmitted = 'routine.run_activation_admitted';

/** Save the organisation's explicit opt-in and the owner's choice of the same profile. */
async function saveAccount(nats: StoreFixture, owner: BrokerOccurrence, personal: Selection,
  registrationRevision: number, accountScopes: string[] | undefined)
{
  const { userId, serverId, profileId } = owner;
  const optInSubject = `connection-company-${serverId}`;
  const optIn = envelope(RoutineExample.Silo, optInSubject, 'connection.company_opt_in_set', {
    serverId, connectionId: BrokerExample.Connection, registrationRevision, enabled: true,
    changedBy: ApprovalActor.Admin, expectedSequence: 0,
  }, connectionOperationId(RoutineExample.Silo, optInSubject, BrokerExample.Enable));
  optIn.source = RoutineExample.Server;
  optIn.commandId = BrokerExample.Enable;
  optIn.principal = { kind: RoutineExample.Human, id: ApprovalActor.Admin };
  await nats.seed([optIn]);
  const profileSubject = `connection-company:${serverId}:${profileId}`;
  const operationId = connectionOperationId(RoutineExample.Silo, profileSubject, BrokerExample.Save);
  const activation = { connectionId: BrokerExample.Connection, ownerKind: BrokerExample.Company,
    purpose: BrokerExample.Company,
    generation: 1, uid: 'uid', resourceVersion: '1',
    endpointDigest: personal.configuration.endpointDigest, operationId,
    changedBy: ApprovalActor.Admin, expectedSequence: 0, appendUntil: Date.now() + BrokerTime.ActivationMs,
    reason: BrokerExample.Create, registrationRevision,
    optInRevision: await nats.store.head(optInSubject) };
  const saved = envelope(RoutineExample.Silo, profileSubject, 'connection.created', {
    siloId: RoutineExample.Silo, custodianId: ApprovalActor.Admin, serverId, profile: profileId,
    secretRef: 'secret:synthetic', activation,
  }, operationId);
  saved.source = RoutineExample.Server;
  saved.commandId = BrokerExample.Save;
  saved.principal = { kind: RoutineExample.Human, id: ApprovalActor.Admin };
  await nats.seed([saved]);
  const profileRevision = await nats.store.head(profileSubject);
  const evidence = { status: BrokerResult.Verified, siloId: RoutineExample.Silo, serverId, profileId,
    ownerKind: BrokerExample.Company, connectionId: BrokerExample.Connection, profileRevision,
    generation: 1, accountId: BrokerExample.Account, accountDigest: digest(BrokerExample.Account),
    configurationDigest: oauthConfigurationDigest(personal.configuration),
    scopes: accountScopes ?? [BrokerExample.Identity, CompanyTool.Read],
    expiresAt: Date.now() + BrokerTime.VerificationMs };
  const selectionSubject = `connection-selection-${userId}-${serverId}`;
  const selection = envelope(RoutineExample.Silo, selectionSubject, ProfileEvent.Selected, {
    action: BrokerExample.Select, userId, serverId, connectionId: BrokerExample.Connection, profileId,
    profileRevision, expectedSequence: 0, ownerKind: BrokerExample.Company, siloId: RoutineExample.Silo,
    generation: 1, accountDigest: evidence.accountDigest,
  }, digest([RoutineExample.Silo, selectionSubject, BrokerExample.Choice]));
  selection.source = RoutineExample.Server;
  selection.commandId = BrokerExample.Choice;
  selection.principal = { kind: RoutineExample.Human, id: userId };
  await nats.seed([selection]);
  return { profileSubject, selectionSubject, evidence, profileRevision };
}

/** Record the approved definition and the exact occurrence admitted to the private turn. */
async function saveOccurrence(nats: StoreFixture, owner: BrokerOccurrence, account: SavedAccount,
  frozenScopes: string[] | undefined)
{
  const { userId, profileId, routineId, occurrenceId } = owner;
  const { evidence, profileRevision } = account;
  const routineSubject = `routine-${routineId}`;
  const original = routineFields(RoutineRecord.Created);
  const originalDefinition = routineDefinitionSchema.parse(original['definition']);
  const definition = { ...originalDefinition, ownerId: userId, assistantId: BrokerExample.Assistant,
    payingGroupId: BrokerExample.Payer, assistantPayingGroupId: BrokerExample.Payer,
    connectionId: BrokerExample.Connection,
    profileId, profileRevision, connectionRevision: profileRevision,
    companyAccountId: evidence.accountId, scopes: frozenScopes ?? evidence.scopes };
  const created = { ...event(`created-${routineId}`, routineSubject, RoutineRecord.Created),
    source: RoutineExample.Server, commandId: `created-${routineId}`,
    principal: { kind: RoutineExample.Human, id: userId },
    data: { ...original, routineId, actorId: userId, status: RoutineExample.Active, definition } };
  const originalDue = routineFields(RoutineRecord.Due);
  const due = { ...event(`due-${routineId}`, routineSubject, RoutineRecord.Due),
    source: RoutineExample.Server, commandId: `due-${routineId}`,
    principal: { kind: RoutineExample.System, id: RoutineExample.Server },
    data: { ...originalDue, routineId, occurrenceId, definition,
      conversationId: BrokerExample.Conversation, turnId: BrokerExample.Turn } };
  const originalActivation = routineActivationSchema.parse(
    routineFields(activationAdmitted));
  const activationEvent = { ...event(`activation-${routineId}`, routineSubject,
    activationAdmitted), source: RoutineExample.Server,
    principal: { kind: RoutineExample.System, id: RoutineExample.Server },
    commandId: `activation-${routineId}`,
    data: { ...originalActivation, routineId, occurrenceId,
      conversationId: BrokerExample.Conversation, turnId: BrokerExample.Turn } };
  await nats.seed([created, due, activationEvent]);
  return routineSubject;
}

/** Review the tools before recording the identity, account and history used to verify a release. */
export async function readyHistory(nats: StoreFixture, owner: BrokerOccurrence, options: FixtureOptions)
{
  const { userId, serverId } = owner;
  const personal = await oauthSelectionFixture(nats, userId, serverId, BrokerExample.Personal);
  if (options.missingToolMapping) {
    Reflect.deleteProperty(personal.configuration.toolScopes, CompanyTool.Write);
  }
  const serverSubject = `mcp-${serverId}`;
  const serverRows = await history(nats.store, serverSubject, RoutineExample.Silo);
  const registrationRevision = serverRows[0]!.sequence;
  let policy = toolPolicyFromRows(serverRows);
  /** Use the same operation when setting policy and reading its reviewed revision. */
  function matchesRequestedTool(tool: typeof policy.tools[number])
  {
    return tool.name === (options.toolName ?? CompanyTool.Read);
  }
  if (options.toolMode) {
    const requestedTool = policy.tools.find(matchesRequestedTool);
    const mode = envelope(RoutineExample.Silo, serverSubject, 'mcp.tool_mode_set', {
      serverId, connectionId: BrokerExample.Connection, toolName: requestedTool!.name,
      toolRevision: requestedTool!.revision, mode: options.toolMode, setBy: ApprovalActor.Admin,
    });
    await nats.seed([mode]);
    const modeRows = await history(nats.store, serverSubject, RoutineExample.Silo);
    policy = toolPolicyFromRows(modeRows);
    personal.configuration.policyRevision = policy.policyRevision;
  }
  if (options.unchangedCatalogue) {
    const now = Date.now();
    const checkedAt = new Date(now);
    const expiresAt = new Date(now + BrokerTime.CatalogueMs);
    const checked = envelope(RoutineExample.Silo, serverSubject, 'mcp.catalogue_checked', {
      serverId, outcome: BrokerResult.Unchanged, schemaDigest: policy.catalogue!.schemaDigest,
      checkedAt: checkedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
    await nats.seed([checked]);
    const checkedRows = await history(nats.store, serverSubject, RoutineExample.Silo);
    policy = toolPolicyFromRows(checkedRows);
  }
  const account = await saveAccount(nats, owner, personal, registrationRevision, options.accountScopes);
  const { profileSubject, selectionSubject, evidence, profileRevision } = account;
  const routineSubject = await saveOccurrence(nats, owner, account, options.frozenScopes);
  const requestedTool = policy.tools.find(matchesRequestedTool);
  return { personal, evidence, profileRevision, selectionRevision: await nats.store.head(selectionSubject),
    policyRevision: policy.policyRevision, schemaDigest: requestedTool!.revision,
    catalogueDigest: policy.catalogue!.schemaDigest,
    profileSubject, selectionSubject, routineSubject };
}
