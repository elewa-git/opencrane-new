/** @file Check the records of a simulated upgrade, including the exact values needed to undo it. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { z } from 'zod';

import { packageRecord } from '../package-record.validator.ts';
import { installedSettings } from '../package-settings.validator.ts';
import type { FixtureOptions } from './package-update-fixture.types.ts';

const execute = promisify(execFile);

const defaultSlot = '1';
const enabled = '1';
const disabled = '0';
const ordinaryUpdate = '';
const fleetRollback = 'fleet-rollback';
const fixtureTimeoutMs = 30_000;
const textField = z.string();
const settingValues = z.record(textField, textField);
const extension = z.json();
const fields = z.record(textField, extension);
const mounts = z.object({ volumeMounts: z.array(fields) });
const container = mounts.catchall(extension);
const mountedPod = z.object({ volumes: z.array(fields), containers: z.array(container) });
const pod = mountedPod.catchall(extension);
const nameAndUid = z.object({ name: textField, uid: textField });
const metadata = nameAndUid.catchall(extension);
const volumeRecord = z.object({ metadata });
const volume = volumeRecord.catchall(extension);
const refusal = z.object({ message: textField, publicMessage: textField });
const simulatedUpdate = z.strictObject({
  gateway: textField,
  runtimeData: settingValues,
  originalRuntimeData: settingValues,
  rendered: textField,
  values: installedSettings,
  effects: z.array(textField),
  servingScanner: z.object({ image: textField, approvedSha: textField }),
  savedScanner: z.object({ approvedSha: textField }),
  refusal: refusal.exactOptional(),
  revision: textField,
  computerImage: textField,
  computerMode: textField,
  computerPod: pod,
  computerPods: z.array(pod),
  expectedPod: pod,
  originalPod: pod,
  volumeClaimTemplates: z.array(fields),
  calls: z.array(z.array(textField)),
  locked: z.boolean(),
  volumes: z.array(volume),
});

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

/** Run the selected update away from live data and discard its temporary files on exit. */
export async function updateFixture(
  fail: boolean, condition = ordinaryUpdate, options: FixtureOptions = {},
)
{
  const directory = await mkdtemp(join(tmpdir(), 'pilot-update-'));
  try {
    const args = ['--experimental-strip-types', '--import',
      './infra/dev-stack/test/package-update-preload.mjs', '--input-type=module', '-e', fixtureSource];
    const env: NodeJS.ProcessEnv = { ...process.env, DEV_STACK_ID: options.slot ?? defaultSlot,
      UPDATE_FIXTURE_ENTRY: options.entry ? enabled : disabled, UPDATE_FIXTURE_FLEET: options.fleet,
      UPDATE_FIXTURE_DIRECTORY: directory, UPDATE_FIXTURE_RUNTIME: JSON.stringify(options.runtime),
      UPDATE_FIXTURE_FAILURE: fail ? enabled : disabled, UPDATE_FIXTURE_CONDITION: condition };
    delete env['OPENCRANE_FLEET_TASK'];
    if (options.fleet !== undefined && condition !== fleetRollback) {
      env['OPENCRANE_FLEET_TASK'] = options.fleet;
    }
    const output = await execute(process.execPath, args, { env, timeout: fixtureTimeoutMs });
    const text = await readFile(join(directory, 'result.json'), 'utf8');
    const result = packageRecord(text, simulatedUpdate);
    return { ...result, output: output.stdout, diagnostics: output.stderr };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

