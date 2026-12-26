/** @file Check that catalogue replay preserves the reviewed account and identity tool. */

import assert from 'node:assert/strict';
import { expect, it, onTestFinished, vi } from 'vitest';

import { history } from '@opencrane/event-store/event-history';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { readToolPolicy, toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { reviewedToolChoices } from '@opencrane/projections/tool-policy';

import { gatewayServices } from '../../../../../infra/dev-stack/private-gateway.ts';
import { AccountReview } from '../account-examples.ts';
import { personalKeyFixture } from '../../support/connections/personal-key.ts';

const afterReviewMs = 140_000;
const expectedReview = { accountMode: AccountReview.Personal, identityTool: AccountReview.Identity };
const writable = 'write';
const invalidChoice = [writable, 'charged'] as const;

/** Recheck the policy after expiry and compare the resulting saved history. */
async function personalReviewSurvives()
{
  const setup = await personalKeyFixture();
  await setup.review();
  await setup.project();
  /** Keep the test process in charge of catalogue updates. */
  async function leader()
  {
    // No competing leader runs in this test.
  }
  const watch = gatewayServices.remoteCatalogueWatch(
    setup.db, setup.nats.store, 'test', leader, setup.remote.network);
  onTestFinished(watch.close);
  /** Release the simulated date when the test finishes. */
  function restoreClock()
  {
    vi.useRealTimers();
  }
  onTestFinished(restoreClock);
  await watch.check();
  const after = await readToolPolicy(setup.nats.store, 'test', setup.serverId);
  const checked = expect(after);
  checked.toMatchObject(expectedReview);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + afterReviewMs);
  await watch.check();
  const replayedRows = await history(setup.nats.store, `mcp-${setup.serverId}`, 'test');
  const replayed = toolPolicyFromRows(replayedRows);
  const restored = expect(replayed);
  restored.toMatchObject(expectedReview);
}
it('marks a server through product commands and keeps the choice through recheck and replay',
  personalReviewSurvives, 120_000);

/** Reject an identity lookup that can write or has no declared price. */
async function refusesUnsafeIdentityChoice(guard: typeof invalidChoice[number])
{
  const setup = await personalKeyFixture();
  const rows = await history(setup.nats.store, `mcp-${setup.serverId}`, 'test');
  const policy = toolPolicyFromRows(rows);
  /** Choose the reviewed identity tool and leave every unrelated tool blocked. */
  function identity(tool: typeof policy.tools[number])
  {
    return tool.name === AccountReview.Identity;
  }
  const chosen = policy.tools.find(identity);
  assert.ok(chosen);
  if (guard === writable)
    chosen.readOnly = false;
  else
    delete chosen.costCents;
  const tools: Parameters<typeof reviewedToolChoices>[1]['tools'] = [];
  assert.ok(policy.catalogue?.tools);
  assert.ok(policy.connectionId);
  for (const declaration of policy.catalogue.tools) {
    tools.push({ name: declaration.name, revision: declaration.revision,
      reviewDigest: toolReviewDigest(declaration), mode: AccountReview.Block });
  }
  const review = { serverId: setup.serverId, connectionId: policy.connectionId,
    catalogueDigest: policy.catalogue.schemaDigest, ...expectedReview,
    policyRevision: policy.policyRevision, reviewedBy: 'admin', tools };
  // Keep every choice blocked so the separate Allow cost guard cannot mask this check.
  assert.equal(reviewedToolChoices(policy, review, Date.now()), null);
}
it.each(invalidChoice)(
  'refuses a %s tool as the reviewed identity tool', refusesUnsafeIdentityChoice, 120_000);
