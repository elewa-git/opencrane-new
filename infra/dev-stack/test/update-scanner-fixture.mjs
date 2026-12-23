import { createHash } from 'node:crypto';
import { scannerApprovalFixture } from '../../clamav/approval-fixture.mjs';

export async function updateScannerFixture(directory, image, age = 0, invalidUpdateEvidence = false) {
  const review = { images: { scanner: image } };
  const fixture = await scannerApprovalFixture(directory, review);
  const manifest = JSON.parse(fixture.files['signatures.json']);
  const updatedAt = new Date(Date.now() - age).toISOString();
  manifest.databaseUpdatedAt = updatedAt;
  for (const database of manifest.databases) {
    database.builtAt = updatedAt;
  }
  if (invalidUpdateEvidence) {
    manifest.updaterEvidence.exitCode = 1;
  }
  const manifestText = JSON.stringify(manifest);
  const hash = createHash('sha256');
  hash.update(manifestText);
  const approvedSha = hash.digest('hex');
  const record = JSON.parse(fixture.files['release.json']);
  record.databaseUpdatedAt = updatedAt;
  record.inspectedAt = updatedAt;
  record.manifestDigest = `sha256:${approvedSha}`;
  const files = { 'signatures.json': manifestText, 'release.json': JSON.stringify(record) };
  return { files, approvedSha };
}
