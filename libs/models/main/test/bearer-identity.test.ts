/** @file Pin which published tools can verify a member's account without a network call. */

import assert from 'node:assert/strict';

import { afterEach, it, vi } from 'vitest';

import { envelope } from '@opencrane/event-store/model-event';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { emptyToolPolicy } from '@opencrane/projections/tool-policy';
import type { ToolPolicy } from '@opencrane/protocol/integrations';

import { identityEvidence, reviewedIdentity } from '../src/bearer-identity.ts';
import * as policyReader from '@opencrane/tools-review/choices';

const locator = 'https://mcp.example.test/mcp';
const revision = 'a'.repeat(64);
const identity = 'identity';
const account = 'account-a';
const remoteSource = 'remote';
const allowed = 'allow';
const personal = 'personal';
const company = 'company';
const registration = {
  serverId: 'server', kind: remoteSource, locator, registeredBy: 'admin',
};
const registered = envelope('test', 'mcp-server', 'mcp.server_registered', registration);
const rows = [{ event: registered, sequence: 1 }];

function restore()
{
  vi.restoreAllMocks();
}
afterEach(restore);

function policyFixture(): ToolPolicy
{
  const source = {
    serverId: 'server', connectionId: 'installed', tools: [], toolCount: 0, schemaDigest: revision,
  };
  const catalogue = mcpServerDiscoveredDataSchema.parse(source);
  const tool = {
    name: identity, revision, reviewed: true, readOnly: true, costCents: 0,
    mode: allowed, suggestion: allowed,
  } as const;
  return {
    ...emptyToolPolicy(), serverId: 'server', connectionId: 'installed', accountMode: personal,
    published: true, identityTool: identity, catalogue, tools: [tool],
  };
}

/** Isolate the verifier's own checks from the projection's refusal rules. */
function supplyPolicy(policy: ToolPolicy)
{
  const reader = vi.spyOn(policyReader, 'toolPolicyFromRows');
  reader.mockReturnValue(policy);
}

/** Return the reviewed route and revision without taking a key or making a request. */
function readsReview()
{
  const policy = policyFixture();
  policy.sequence = 7;
  supplyPolicy(policy);
  const expected = {
    serverId: registration.serverId,
    sequence: policy.sequence,
    locator,
    toolName: identity,
    toolRevision: revision,
    catalogueRevision: revision,
  };
  const review = reviewedIdentity(rows);
  assert.deepEqual(review, expected);
  const evidence = {
    toolName: identity, toolRevision: revision,
    account: { issuer: locator, subject: account, scopes: [], expiresAt: Number.MAX_SAFE_INTEGER },
  };
  assert.deepEqual(identityEvidence(review, account), evidence);
}

it('returns only the published identity tool and its registered destination', readsReview);

const PolicyFault = {
  Writable: 'read-only',
  Unreviewed: 'reviewed',
  NoPrice: 'zero-cost',
  Company: 'personal',
  Hidden: 'published',
  Missing: 'named-tool',
} as const;

function refuseInvalidIdentityPolicy(guard: string)
{
  const policy = policyFixture();
  const tool = policy.tools[0];
  assert.ok(tool);
  if (guard === PolicyFault.Writable)
    tool.readOnly = false;
  if (guard === PolicyFault.Unreviewed)
    tool.reviewed = false;
  if (guard === PolicyFault.NoPrice)
    delete tool.costCents;
  if (guard === PolicyFault.Company)
    policy.accountMode = company;
  if (guard === PolicyFault.Hidden)
    policy.published = false;
  if (guard === PolicyFault.Missing)
    policy.tools = [];
  supplyPolicy(policy);
  function read()
  {
    return reviewedIdentity(rows);
  }
  assert.throws(read, /Identity check unavailable/);
}

const policyFaults = Object.values(PolicyFault);
const checkPolicy = it.each(policyFaults);
checkPolicy('refuses an invalid identity policy before DNS: %s', refuseInvalidIdentityPolicy);

function leavesUnverified()
{
  const policy = policyFixture();
  delete policy.identityTool;
  supplyPolicy(policy);
  assert.equal(reviewedIdentity(rows), undefined);
}

it('leaves an account unverified when the catalogue has no identity tool', leavesUnverified);
