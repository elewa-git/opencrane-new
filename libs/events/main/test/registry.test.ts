/** @file Keep the registered event names, streams, example records and validators aligned. */
import { assert, describe, expect, it } from 'vitest';
import {
  computerViewRefusedDataSchema,
  computerViewStoppedDataSchema,
} from '@opencrane/events-computers-viewing/views';
import { approvalDecidedDataSchema } from '@opencrane/events-tools-approvals/decision';
import {
  effectObservedDataSchema,
  effectResolvedDataSchema,
  effectUncertainDataSchema,
} from '@opencrane/events-effects';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { memberJoinedDataSchema } from '@opencrane/events-people-membership';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { readHostedInstallation } from '@opencrane/events-tools-registration/server';
import { parseEventByType } from '../src/parse.ts';
import { eventRegistry } from '../src/registry.ts';
import { getEventDefinition, listEventTypes } from '../src/event-lookup.ts';

const member = 'human';
const service = 'system';
const assistant = 'agent';
const humanOperator = { kind: member, id: 'operator' } as const;
const registered = 'mcp.server_registered';
const hosted = 'hosted';
const remote = 'remote';
const upstream = { host: 'api.example.com', port: 443 };
const imageInstallation = { platform: 'linux/amd64', attemptId: 1, upstream };
const digest = 'a'.repeat(64);
const registration = {
  serverId: 'server',
  registeredBy: humanOperator.id,
  kind: hosted,
  locator: `registry.example.com/org/server@sha256:${digest}`,
};
const installation = { ...registration, installation: imageInstallation };
const record = {
  id: 'installation-1',
  silo: 'example',
  subject: 'mcp-server',
  time: '2026-01-01T00:00:00.000Z',
  source: 'registration-test',
  type: registered,
  correlation: {},
  data: installation,
};
const image = { ...record, principal: humanOperator };

/** Use a registration and a later discovery to exercise the rule on the server stream. */
function checksServerSubject()
{
  const discovered = 'mcp.server_discovered';
  const data = { serverId: 'server', toolCount: 3, schemaDigest: digest };
  const discovery = { ...image, type: discovered, data };
  for (const saved of [image, discovery]) {
    const misplaced = { ...saved, subject: 'mcp-other' };
    assert.isTrue(parseEventByType(saved).success);
    assert.isFalse(parseEventByType(misplaced).success);
  }
}

it('requires the saved server ID to match its stream on registration and discovery',
  checksServerSubject);

/** A stream name cannot supply a missing server ID or correct a malformed payload. */
function rejectsMissingServerIdentity()
{
  const malformed = [null, false, [], {}, { ...installation, serverId: 1 }];
  for (const data of malformed) {
    const saved = { ...image, data };
    assert.isFalse(parseEventByType(saved).success);
  }
}

it('rejects a missing or malformed server identity', rejectsMissingServerIdentity);

/** Require a validated first installation and the same principal who registered it. */
function checkInstallation()
{
  const expected = {
    serverId: registration.serverId,
    locator: registration.locator,
    installation: imageInstallation,
  };
  const saved = readHostedInstallation(image);
  const actual = expect(saved);
  actual.toEqual(expected);
}

/** Reject an unrelated event, a missing principal, a service, an agent and a different member. */
function rejectOtherPrincipals()
{
  const system = { kind: service, id: humanOperator.id } as const;
  const agent = { kind: assistant, id: humanOperator.id } as const;
  const other = { ...humanOperator, id: 'other' };
  const changed = 'mcp.tools_changed';
  const reports = [
    { ...image, type: changed },
    record,
    { ...image, principal: system },
    { ...image, principal: agent },
    { ...image, principal: other },
  ];
  for (const report of reports)
  {
    const result = readHostedInstallation(report);
    const check = expect(result);
    check.toBeUndefined();
  }
}

/** Reject malformed records and registrations that never requested this scan. */
function rejectOtherRegistrations()
{
  const webServer = { ...registration, kind: remote, locator: 'https://example.com/mcp' };
  const retry = { ...imageInstallation, attemptId: 2 };
  const noDigest = { ...installation, locator: 'registry.example.com/org/server' };
  const records = [registration, webServer, noDigest, { ...installation, installation: retry }];
  for (const data of records)
  {
    const report = { ...image, data };
    const result = readHostedInstallation(report);
    const check = expect(result);
    check.toBeUndefined();
  }
}

it('reads the image and first attempt saved by the registering member', checkInstallation);
it('rejects installation claims from other events and principals', rejectOtherPrincipals);
it('rejects unpinned images, later attempts and other registrations', rejectOtherRegistrations);

/** Check that recording an uncertain cost and resolving it use the same validators as replay. */
function checkEffectContracts()
{
  const uncertain = getEventDefinition('effect.uncertain');
  const resolved = getEventDefinition('effect.resolved');
  const uncertainCheck = expect(uncertain?.dataSchema);
  const resolvedCheck = expect(resolved?.dataSchema);
  uncertainCheck.toBe(effectUncertainDataSchema);
  resolvedCheck.toBe(effectResolvedDataSchema);
}

it('uses the same uncertainty and resolution checks as budget replay', checkEffectContracts);

/** A repeated name would hide one schema during lookup. */
function checksUniqueNames()
{
  const types = listEventTypes();
  const names = new Set(types);
  assert.strictEqual(names.size, types.length);
}

/** Require the writer's stream and an explanation for every change. */
function checksDefinitionDetails()
{
  for (const entry of eventRegistry) {
    assert.isAbove(entry.stream.length, 0);
    assert.isAbove(entry.description.length, 0);
  }
}

/** Keep a missing definition distinct from a registered change. */
function checksLookup()
{
  const known = getEventDefinition('member.joined');
  const absent = getEventDefinition('no.such.event');
  assert.strictEqual(known?.stream, 'member');
  assert.isUndefined(absent);
}

/** Keep a Computer's tool set distinct from the tools published by a registered server. */
function checksToolStreams()
{
  const former = getEventDefinition('mcp.tool_list_changed');
  const published = getEventDefinition('mcp.tools_changed');
  const installed = getEventDefinition('toolset.changed');
  assert.isUndefined(former);
  assert.strictEqual(published?.stream, 'mcp');
  assert.strictEqual(installed?.stream, 'toolset');
}

/** A direct reader and a reader using the registry must share each validator. */
function checksRegisteredSchemas()
{
  const joined = getEventDefinition('member.joined');
  const posted = getEventDefinition('message.posted');
  const decided = getEventDefinition('approval.decided');
  const observed = getEventDefinition('effect.observed');
  assert.strictEqual(joined?.dataSchema, memberJoinedDataSchema);
  assert.strictEqual(posted?.dataSchema, messagePostedDataSchema);
  assert.strictEqual(decided?.dataSchema, approvalDecidedDataSchema);
  assert.strictEqual(observed?.dataSchema, effectObservedDataSchema);
}

/** Every registered record must reject a payload with unrelated fields. */
function rejectsArbitraryData()
{
  for (const entry of eventRegistry) {
    const payload = { anything: 'goes' };
    const result = entry.dataSchema.safeParse(payload);
    assert.isFalse(result.success);
  }
}

/** Compare the registered streams with the names in the catalogue. */
function checksCatalogueStreams()
{
  const expectedStreams = [
    'org',
    'member',
    'team',
    'assistant',
    'computer',
    'toolset',
    'conversation',
    'approval',
    'effect',
    'mcp',
    'connection',
    'grant',
    'budget',
    'scope',
    'routine',
    'delegation',
    'security',
  ];
  const actualStreams = new Set<string>();
  for (const entry of eventRegistry)
    actualStreams.add(entry.stream);
  for (const stream of expectedStreams)
    assert.isTrue(actualStreams.has(stream));
}

/** Run the checks shared by registration and lookup. */
function registryChecks()
{
  it('has no duplicate event types', checksUniqueNames);
  it('gives every entry a non-empty stream and description', checksDefinitionDetails);
  it('finds a known event by type', checksLookup);
  it('names the MCP tool-change event mcp.tools_changed, and the computer one toolset.changed',
    checksToolStreams);
  it('reuses the same four schema instances for their events', checksRegisteredSchemas);
  it('rejects arbitrary data for every event type', rejectsArbitraryData);
  it('carries at least one entry for every stream named in the catalogue', checksCatalogueStreams);
}

describe('eventRegistry', registryChecks);

function checksViewReasons()
{
  const stopped = getEventDefinition('computer.view_stopped');
  const refused = getEventDefinition('computer.view_refused');
  assert.strictEqual(stopped?.dataSchema, computerViewStoppedDataSchema);
  assert.strictEqual(refused?.dataSchema, computerViewRefusedDataSchema);

  const stops = [
    'disconnected', 'access_changed', 'expired', 'protocol', 'slow_viewer',
    'upstream', 'shutdown', 'unavailable',
  ];
  const refusals = ['admission', 'upgrade', 'capacity', 'unavailable'];
  assert.deepEqual(computerViewStoppedDataSchema.shape.reason.options, stops);
  assert.deepEqual(computerViewRefusedDataSchema.shape.reason.options, refusals);
}

it('keeps desktop session stops distinct from refused views', checksViewReasons);

/** Keep historical revocations readable when only the recipient id was saved. */
function checksGrantRecipients()
{
  const given = getEventDefinition('grant.given');
  const revoked = getEventDefinition('grant.revoked');
  assert.strictEqual(given?.dataSchema, grantGivenDataSchema);
  assert.strictEqual(revoked?.dataSchema, grantRevokedDataSchema);

  const modelResource = 'model';
  const resource = { resourceType: modelResource, resourceId: 'model_1', granteeId: 'reader_1' };
  const award = { ...resource, grantedBy: 'admin_1' };
  const revoke = { ...resource, revokedBy: 'admin_1' };
  const recipients = ['member', 'team', 'assistant'] as const;
  for (const granteeKind of recipients) {
    const issued = { ...award, granteeKind };
    const cancelled = { ...revoke, granteeKind };
    assert.deepEqual(grantGivenDataSchema.parse(issued), issued);
    assert.deepEqual(grantRevokedDataSchema.parse(cancelled), cancelled);
  }

  const missing = grantGivenDataSchema.safeParse(award);
  const outsideGrantCategories = 'viewer';
  const invalid = { ...revoke, granteeKind: outsideGrantCategories };
  const invalidRecipient = grantRevokedDataSchema.safeParse(invalid);
  assert.isFalse(missing.success);
  assert.deepEqual(grantRevokedDataSchema.parse(revoke), revoke);
  assert.isFalse(invalidRecipient.success);
}

it('requires a recipient kind on grants and accepts earlier revocations', checksGrantRecipients);

/** A posted attachment must use the same identifier as its upload. */
function checkAttachmentIds()
{
  const attachments = messagePostedDataSchema.shape.attachmentIds.unwrap();
  assert.strictEqual(attachments.element, fileUploadedDataSchema.shape.fileId);
  assert.strictEqual(attachments.element, recordIdSchema);

  const sample = 'file_A-1';
  const full = Array<string>(100);
  full.fill(sample);
  assert.deepEqual(attachments.parse(full), full);
  assert.deepEqual(attachments.parse([]), []);
  const invalid = [[...full, sample], [''], ['a.b'], ['x'.repeat(201)]];
  for (const ids of invalid) {
    const result = attachments.safeParse(ids);
    assert.isFalse(result.success);
  }
}

it('checks posted attachment ids against the upload contract', checkAttachmentIds);
