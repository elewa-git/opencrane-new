import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export type PodVolumes = {
  volumes: object[];
  containers: Array<{ volumeMounts: object[] }>;
};

export type FixtureOptions = {
  slot?: string;
  entry?: boolean;
  fleet?: string;
  runtime?: Record<string, string>;
};

const fixtureSource = `
      import { applyPilotUpdate, upgradePackage, rollbackPackage, verifyPackageOwner } from
        './infra/dev-stack/packaged.ts';
      import { packageCommandMessage } from './infra/dev-stack/package-error.ts';
      const condition = process.env.UPDATE_FIXTURE_CONDITION;
      try {
        if (condition === 'ownership-without-warm-up') {
          await verifyPackageOwner();
        } else if (process.env.UPDATE_FIXTURE_ENTRY === '1') {
          await upgradePackage();
        } else {
          await applyPilotUpdate(globalThis.packageUpdateOwner, '2', globalThis.packageUpdateSettings,
            '${'a'.repeat(40)}');
        }
      } catch (error) {
        globalThis.packageUpdateFailure = {
          message: error.message, publicMessage: packageCommandMessage(error),
        };
        if ((condition === 'expired-valid-target' || condition === 'scanner-margin' ||
            condition === 'expired-refreshed-scanner') &&
            process.env.OPENCRANE_FLEET_TASK === undefined) {
          console.log(packageCommandMessage(error));
        } else {
          console.log(error.message);
        }
        if (condition === 'rollback-error' && error instanceof AggregateError &&
            error.errors.includes(error.cause)) {
          console.log('Rollback cause retained');
        }
      }
      const manual = condition?.startsWith('wrong-') || [
        'manual-rollback', 'rollback-error', 'rollback-recovery', 'added-home-manual',
        'key-check-manual', 'key-check-lost-before-rollback',
        'key-check-approval-lost-before-rollback',
        'fleet-rollback', 'foreign-lock',
      ].includes(condition);
      if (manual) {
        try {
          globalThis.replaceUpdateIdentity(condition);
          globalThis.prepareRollback();
          if (condition === 'fleet-rollback') {
            process.env.OPENCRANE_FLEET_TASK = process.env.UPDATE_FIXTURE_FLEET;
          }
          await rollbackPackage('2');
        } catch (error) {
          console.log(error.message);
        }
      }
      globalThis.snapshotPackageUpdate();`;

export async function updateFixture(fail: boolean, condition = '', options: FixtureOptions = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'pilot-update-'));
  try {
    const args = ['--experimental-strip-types', '--import',
      './infra/dev-stack/test/package-update-preload.mjs', '--input-type=module', '-e', fixtureSource];
    const env: NodeJS.ProcessEnv = { ...process.env, DEV_STACK_ID: options.slot ?? '1',
      UPDATE_FIXTURE_ENTRY: options.entry ? '1' : '0', UPDATE_FIXTURE_FLEET: options.fleet,
      UPDATE_FIXTURE_DIRECTORY: directory, UPDATE_FIXTURE_RUNTIME: JSON.stringify(options.runtime),
      UPDATE_FIXTURE_FAILURE: fail ? '1' : '0', UPDATE_FIXTURE_CONDITION: condition };
    delete env['OPENCRANE_FLEET_TASK'];
    if (options.fleet !== undefined && condition !== 'fleet-rollback') {
      env['OPENCRANE_FLEET_TASK'] = options.fleet;
    }
    const output = await execute(process.execPath, args, { env, timeout: 30_000 });
    const text = await readFile(join(directory, 'result.json'), 'utf8');
    const result = JSON.parse(text) as {
      gateway: string;
      runtimeData: Record<string, string>;
      originalRuntimeData: Record<string, string>;
      rendered: string;
      values: Record<string, unknown>;
      effects: string[];
      servingScanner: { image: string; approvedSha: string };
      savedScanner: { approvedSha: string };
      refusal?: { message: string; publicMessage: string };
      revision: string;
      computerImage: string;
      computerMode: string;
      computerPod: PodVolumes;
      computerPods: PodVolumes[];
      expectedPod: PodVolumes;
      originalPod: PodVolumes;
      volumeClaimTemplates: object[];
      calls: string[][];
      locked: boolean;
      volumes: Array<{ metadata: { name: string; uid: string } }>;
    };
    return { ...result, output: output.stdout, diagnostics: output.stderr };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

