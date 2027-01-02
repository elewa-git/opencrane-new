import assert from 'node:assert/strict';
import { cp, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { preProcessFile } from 'typescript';

const files = [
  'infra/clamav/approval.mjs',
  'infra/clamav/ci-approval.mjs',
  'infra/clamav/release.mjs',
  'infra/clamav/refresh.mjs',
  'infra/clamav/database.mjs',
  'infra/package/prepare-nats-routes.ts',
  'infra/package/application-approval.mjs',
  'infra/package/publish-approved-images.mjs',
  'infra/package/publish-package-image.mjs',
  'infra/package/scanner-refresh.mjs',
  'infra/package/scanner-rollout.mjs',
  'infra/package/check-nats-inputs.ts',
  'infra/package/public-settings.mjs',
  'infra/package/model-settings.ts',
  'infra/package/model-settings.types.ts',
  'infra/package/immutable-secret.ts',
  'infra/package/key-check-secrets.ts',
  'infra/package/key-check-secrets.types.ts',
  'infra/package/key-check-secrets-websites.ts',
  'infra/dev-stack/bounded-input.ts',
  'infra/dev-stack/command-limits.ts',
  'infra/dev-stack/computer-image-pull.ts',
  'infra/dev-stack/cnpg.ts',
  'infra/dev-stack/cnpg-backup.ts',
  'infra/dev-stack/cnpg-backup-identity.ts',
  'infra/dev-stack/config.ts',
  'infra/dev-stack/identity.ts',
  'infra/dev-stack/journey-guard.ts',
  'infra/dev-stack/key-check-certificates.ts',
  'infra/dev-stack/packaged.ts',
  'infra/dev-stack/packaged.types.ts',
  'infra/dev-stack/package-record.validator.ts',
  'infra/dev-stack/package-settings.validator.ts',
  'infra/dev-stack/package-warm-up.ts',
  'infra/dev-stack/pilot-update.ts',
  'infra/dev-stack/pilot-update-backup.ts',
  'infra/dev-stack/pilot-update-scanner.ts',
  'infra/dev-stack/pilot-computers.ts',
  'infra/package/scheduled-backup.ts',
  'infra/package/pilot-member-keys.ts',
  'infra/package/pilot-memory-history.ts',
  'infra/package/memory-restore-check.ts',
  'libs/isolation/workloads/kubernetes/src/computer-ownership.logic.ts',
  'libs/isolation/workloads/kubernetes/src/computer-readiness.logic.ts',
  'libs/isolation/workloads/kubernetes/src/computer-template.logic.ts',
  'libs/isolation/workloads/kubernetes/src/kubernetes.ts',
  'libs/isolation/workloads/kubernetes/src/kubernetes.types.ts',
  'libs/isolation/workloads/kubernetes/src/kubernetes-field.ts',
  'libs/isolation/workloads/kubernetes/src/kubernetes-values.ts',
  'infra/package/backup-bytes.ts',
  'infra/package/event-backup.ts',
  'infra/package/event-restore.ts',
  'infra/package/pilot-file-inventory.ts',
  'infra/package/pilot-writers.ts',
  'infra/dev-stack/package-error.ts',
  'infra/dev-stack/package-review.ts',
  'infra/dev-stack/package-hosts.ts',
  'infra/package/host-preflight.mjs',
  'infra/dev-stack/private-directories.ts',
  'infra/dev-stack/target.ts',
  'infra/package/journey-check.ts',
  'apps/ops/src/provisioning/openssl.ts',
  'libs/event-store/nats/identity/src/certificates.ts',
  'tests/fixtures/nats-network/test/certificates.ts',
];

async function checkImports(file: string) {
  const source = await readFile(file, 'utf8');
  const imports = preProcessFile(source, true, true);
  for (const imported of imports.importedFiles) {
    if (!imported.fileName.startsWith('.')) {
      continue;
    }
    const dependency = join(dirname(file), imported.fileName);
    assert.ok(files.includes(dependency),
      `Add ${dependency} to the packaged fixture files; ${file} imports it`);
  }
}

export async function copyPackagedFixture(worktree: string) {
  await mkdir(join(worktree, 'infra/nats'), { recursive: true });
  await cp('infra/nats/nats.conf', join(worktree, 'infra/nats/nats.conf'));
  // Check every copied module so a new import names the missing fixture file immediately.
  for (const file of files) {
    await checkImports(file);
    const destination = join(worktree, file);
    await mkdir(dirname(destination), { recursive: true });
    await cp(file, destination);
  }
}
