import { afterEach, assert, beforeEach, it } from 'vitest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { natsFixture } from '@opencrane/event-store/testing';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import { envelope } from '@opencrane/event-store/model-event';
import { writeHostedAdmission } from '../../src/dispatcher/images/image-admission-writer.ts';
import { hasAuthenticatedImageEvidence } from '../../src/dispatcher/images/image-walk.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;

async function setup()
{
  nats = await natsFixture();
}

async function cleanup()
{
  await nats.close();
}

beforeEach(setup);
afterEach(cleanup);

async function refusesInventedEvidenceWithWriterStore()
{
  const silo = 'test';
  const serverId = 'proof-test';
  const digest = 'a'.repeat(64);
  const now = new Date();
  const checkedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + 60_000).toISOString();
  const receipt = { verdict: 'pass', checkedAt, expiresAt, engineVersion: '1',
    reportDigest: digest };
  const scanReceipt = { ...receipt, databaseDigest: digest, databaseUpdatedAt: checkedAt };
  const result = hostedImageCheckedSchema.parse({ serverId, attemptId: 1,
    imageDigest: digest, platform: 'linux/amd64',
    checks: { signature: receipt, licence: receipt,
      vulnerability: scanReceipt, malware: scanReceipt } });
  const hosted = 'hosted';
  const member = 'human';
  const registration = { serverId, registeredBy: 'alice', kind: hosted,
    locator: `ghcr.io/elewa/test@sha256:${digest}`,
    installation: { attemptId: 1, platform: 'linux/amd64',
      upstream: { host: 'api.github.com', port: 443 } } };
  const event = envelope(silo, `mcp-${serverId}`, 'mcp.server_registered', registration);
  event.principal = { kind: member, id: 'alice' };
  assert.strictEqual((await nats.store.append({ event, expectedSequence: 0 })).status, 'appended');

  const inventedProof = { silo, serverId, attemptId: 1, imageDigest: digest,
    platform: 'linux/amd64', malware: result.checks.malware };
  function matchingEvidence()
  {
    return Promise.resolve({ verdict: 'clean' as const, malware: result.checks.malware });
  }
  assert.strictEqual(hasAuthenticatedImageEvidence(inventedProof), false);
  const proof = { scanEvidence: inventedProof, validateEvidence: matchingEvidence };
  const outcome = await writeHostedAdmission(nats.store, silo, result, now, proof);
  assert.strictEqual(outcome.status, 'conflict');
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`mcp-${serverId}`))
    rows.push(row);
  assert.lengthOf(rows, 1);
}

it('refuses invented proof even when its caller has the writer store',
  refusesInventedEvidenceWithWriterStore);
