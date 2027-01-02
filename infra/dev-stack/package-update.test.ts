import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modelRuntimeSettings } from '../package/model-settings.ts';
import type { PackageModels } from '../package/model-settings.types.ts';
import { packageRecord } from './package-record.validator.ts';
import { installedSettings } from './package-settings.validator.ts';
import { updateFixture } from './test/package-update-fixture.ts';
import type { PodVolumes } from './test/package-update-fixture.types.ts';

// Keep the expected tool arguments independent of the installer implementation.
const helmProgram = 'helm';
const kubectlProgram = 'kubectl';
const upgradeVerb = 'upgrade';
const rollbackVerb = 'rollback';
const releaseLock = 'release';
const scannerMargin = 'scanner-margin';
const unapprovedApplication = 'unapproved-application';
const expiryDuringBuild = 'expired-target-after-build';
const noMessage = '';
const stub = 'stub';
const provider = 'provider';

function retainsHelmSettingsForScannerChecks()
{
  const values = {
    adminApi: { replicas: 2 },
    exposure: { public: { enabled: true, host: 'fixture.invalid', tlsSecret: 'public-tls' } },
    secrets: { scanner: 'scanner-previous', nats: 'event-log', runtime: 'runtime' },
    models: { mode: stub, fleetTask: true },
    runtimeSettings: { MODEL_GATEWAY_PORT: '43000' },
    pilotRestore: { enabled: false, backupId: '' },
    personalApprovalRevision: 'saved-revision',
  };
  const saved = packageRecord(JSON.stringify(values), installedSettings);
  assert.deepEqual(saved, values);
}

test('keep the full Helm values for the scanner preflight', retainsHelmSettingsForScannerChecks);

async function rejectsMalformedInstallationRecords()
{
  const options = { entry: true };
  for (const condition of ['malformed-release', 'truncated-namespace'])
  {
    const result = await updateFixture(false, condition, options);
    assert.match(result.output, /Malformed package record/u);
    assert.doesNotMatch(result.output, /private-value-canary/u);
    assert.doesNotMatch(result.diagnostics, /private-value-canary/u);
    assert.equal(result.calls.some(isBackupVerification), false);
    assert.equal(result.calls.some(isUpgrade), false);
    assert.equal(result.revision, '2');
  }
}

test('malformed package records stop an update before backup', rejectsMalformedInstallationRecords);

async function restoresGatewayAfterUpgrade()
{
  const result = await updateFixture(false);
  assert.equal(result.revision, '3');
  assert.equal(result.gateway, 'http://10.0.0.8:43000');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'b'.repeat(64)}`);
  const patch = result.calls.findIndex(isGatewayPatch);
  const ready = result.calls.findIndex(isReadinessCheck);
  assert.ok(patch > 0 && patch < ready, 'Reapply the gateway before readiness checks');
}

function isGatewayPatch(args: string[])
{
  return args.includes('patch') && args.includes('computer-runtime');
}

function isReadinessCheck(args: string[])
{
  return args.includes('rollout');
}

async function restoresGatewayAfterRollback()
{
  const result = await updateFixture(true);
  assert.match(result.output, /revision 2 was restored/u);
  assert.equal(result.revision, '2');
  assert.equal(result.gateway, 'http://10.0.0.8:43000');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'a'.repeat(64)}`);
  const patches = result.calls.filter(isGatewayPatch);
  assert.equal(patches.length, 3, 'Both update steps and rollback reset the gateway');
  const rollback = result.calls.find(isRollback);
  assert.equal(rollback?.includes('--wait=false'), true);
  assert.equal(rollback?.includes('--wait'), false, 'Leave the unused recovery claim unbound');
  function waitsForServer(args: string[])
  {
    return args.includes('rollout') && args.includes('deployment/server');
  }
  assert.equal(result.calls.some(waitsForServer), true);
}

async function backsUpBeforeChangingRelease()
{
  const result = await updateFixture(false);
  const backup = result.calls.findIndex(isBackupVerification);
  const upgrade = result.calls.findIndex(isUpgrade);
  assert.ok(backup >= 0 && backup < upgrade, 'Verify an exported backup before Helm changes');
}

function isBackupVerification(args: string[])
{
  return args.includes('show') && args.includes('infra/package/scheduled-backup-run.ts');
}

function isUpgrade(args: string[])
{
  return args[0] === helmProgram && args[1] === upgradeVerb;
}

async function refusesManualBackup()
{
  const result = await updateFixture(false, 'manual-backup');
  assert.match(result.output, /backup/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

async function refusesExpiredInstalledScanner()
{
  const result = await updateFixture(false, 'expired-valid-target');
  assert.match(result.output, /Cannot start the update.*rollback.*scanner approval/iu);
  assert.equal(result.revision, '2');
  assert.equal(result.calls.some(isUpgrade), false);
  assert.equal(result.calls.some(isBackupVerification), false);
}

async function refusesUntrackedChart()
{
  const result = await updateFixture(false, 'untracked-chart');
  assert.match(result.output, /untracked/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

async function refusesChangedSource()
{
  const result = await updateFixture(false, 'changed-source');
  assert.match(result.output, /source revision changed/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

async function refusesWrongRollbackTarget()
{
  for (const condition of ['wrong-record', 'wrong-release', 'wrong-volume']) {
    const result = await updateFixture(false, condition);
    assert.match(result.output, /another installation|volumes differ/u);
    assert.equal(result.calls.some(isRollback), false);
  }
}

function isRollback(args: string[])
{
  return args[0] === helmProgram && args[1] === rollbackVerb;
}

async function refusesRecoveryInstall()
{
  const result = await updateFixture(false, 'recovery');
  assert.match(result.output, /recovery installation/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

async function retainsLockWhenRollbackCannotRestart()
{
  const result = await updateFixture(true, 'expired-after-upgrade');
  assert.match(result.output, /rollback could not be confirmed/u);
  assert.equal(result.calls.some(isRollback), false);
  function releasesLock(args: string[])
  {
    return args.at(-1) === releaseLock;
  }
  assert.equal(result.calls.some(releasesLock), false);
}

async function releasesLockWhenSourceChangesBeforeHelm()
{
  const result = await updateFixture(false, 'source-changed-before-helm');
  assert.match(result.output, /source revision changed/u);
  assert.equal(result.calls.some(isUpgrade), false);
  function releasesLock(args: string[])
  {
    return args.at(-1) === releaseLock;
  }
  assert.equal(result.calls.some(releasesLock), true);
}

async function leavesIdleComputerStateWithTheWorker()
{
  const result = await updateFixture(false, 'computer-idles-during-build');
  assert.equal(result.output, '');
  assert.equal(result.revision, '3');
  assert.equal(result.computerMode, 'Suspended');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'b'.repeat(64)}`);
  assert.equal(result.calls.some(isRollback), false);
}

async function returnsToTheSavedRevision()
{
  const result = await updateFixture(false, 'manual-rollback');
  assert.equal(result.output, '');
  assert.equal(result.revision, '2');
  assert.equal(result.gateway, 'http://10.0.0.8:43000');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'a'.repeat(64)}`);
}

test('an in-place update repairs the gateway that Helm resets', restoresGatewayAfterUpgrade);
test('a failed update restores the recorded revision and its gateway', restoresGatewayAfterRollback);
test('the update verifies its backup before changing the release', backsUpBeforeChangingRelease);
test('a manual backup blocks the update before Helm changes', refusesManualBackup);
test('an expired installed scanner refuses the update before backup or Helm changes',
  refusesExpiredInstalledScanner);
test('an untracked chart object blocks the update', refusesUntrackedChart);
test('a different checkout cannot use the earlier source approval', refusesChangedSource);
test('manual rollback refuses another installation even when the revision number matches',
  refusesWrongRollbackTarget);
test('an update refuses a recovery installation', refusesRecoveryInstall);
test('an expired scanner prevents rollback and keeps backup maintenance locked',
  retainsLockWhenRollbackCannotRestart);
test('a source change before Helm releases the update lock without changing service',
  releasesLockWhenSourceChangesBeforeHelm);
test('a computer that becomes idle during the build keeps its saved lifecycle state',
  leavesIdleComputerStateWithTheWorker);
test('manual rollback returns the recorded installation to its earlier images',
  returnsToTheSavedRevision);

async function refusesFleetUpdate()
{
  for (const fleet of ['', 'fixture-task']) {
    const options = { slot: '2', entry: true, fleet };
    const result = await updateFixture(false, '', options);
    assert.match(result.output, /[Ff]leet/u);
    assert.equal(result.calls.length, 0, 'Refuse before reading or changing the cluster');
  }
}

async function refusesFleetRollback()
{
  for (const fleet of ['', 'fixture-task']) {
    const options = { slot: '2', fleet };
    const result = await updateFixture(false, 'fleet-rollback', options);
    assert.match(result.output, /[Ff]leet/u);
    assert.equal(result.calls.some(isRollback), false);
    assert.equal(result.revision, '3');
  }
}

async function operatorCanUpdateAndRollbackSlotTwo()
{
  const options = { slot: '2', entry: true };
  const result = await updateFixture(false, 'manual-rollback', options);
  assert.match(result.output, /^PASS applied application approval from GitHub run fixture\n$/u);
  assert.equal(result.calls.some(isUpgrade), true);
  assert.equal(result.calls.some(isRollback), true);
  assert.equal(result.revision, '2');
  const upgrade = result.calls.findIndex(isUpgrade);
  const setup = result.calls.slice(0, upgrade);
  const roles = [
    'gateway-key-check-server', 'gateway-key-check-agent-gateway',
    'personal-key-approval-agent-gateway', 'personal-key-approval-approver',
  ];
  for (const role of roles) {
    function readsRole(args: string[])
    {
      return args.includes(role) && args.includes('secret') && args.includes('get');
    }
    const reads = setup.filter(readsRole);
    assert.equal(reads.length, 3, 'Check before creation, after writing and after the build');
  }
}

async function refusesInheritedCredentials()
{
  const runtime = { GATEWAY_KEY_CHECK_KEY_FILE: 'wrong-role' };
  const options = { entry: true, runtime };
  const result = await updateFixture(false, '', options);
  assert.match(result.output, /key check settings must stay out of shared/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

test('an existing shared runtime Secret cannot inject key check settings on upgrade',
  refusesInheritedCredentials);

/** Exercise only the simulated cluster. Never reuse a private path from an earlier install. */
async function refusesInheritedCustody()
{
  const runtime = { CONNECTION_CUSTODY_FILE: '/private-custody-path' };
  const options = { entry: true, runtime };
  const result = await updateFixture(false, noMessage, options);
  assert.match(result.output, /custody settings must stay out of shared/u);
  assert.doesNotMatch(result.output, /private-custody-path/u);
  assert.equal(result.calls.some(isUpgrade), false);
}

await test('a package upgrade refuses inherited connection custody', refusesInheritedCustody);

/** A recorded release can predate the chart rule. Check both its settings and current Secrets. */
async function refusesRollbackCustody()
{
  const records = ['wrong-custody-settings', 'wrong-custody-runtime', 'wrong-custody-files'];
  for (const record of records)
  {
    const result = await updateFixture(false, record);
    assert.equal(result.calls.some(isUpgrade), true);
    assert.match(result.output, /custody settings must stay out of shared/u, record);
    assert.doesNotMatch(result.output, /private-custody-path/u);
    assert.equal(result.calls.some(isRollback), false, record);
  }
}

await test('a package rollback refuses shared connection custody', refusesRollbackCustody);

async function rollsBackWithExcludedBackupJob()
{
  const result = await updateFixture(true, 'backup-during-update');
  assert.match(result.output, /revision 2 was restored/u);
  assert.equal(result.revision, '2');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'a'.repeat(64)}`);
  assert.equal(result.locked, false);
}

async function resumesTheSavedRollback()
{
  const result = await updateFixture(true, 'rollback-error');
  assert.match(result.output, /rollback could not be confirmed/u);
  assert.match(result.output, /Rollback cause retained/u);
  assert.doesNotMatch(result.output, /unfinished maintenance/u);
  const rollbacks = result.calls.filter(isRollback);
  assert.equal(rollbacks.length, 2);
  assert.equal(result.revision, '2');
  assert.equal(result.computerImage, `registry.invalid/package@sha256:${'a'.repeat(64)}`);
  assert.equal(result.locked, false);
}

async function refusesAnotherUpdatesLock()
{
  const result = await updateFixture(false, 'foreign-lock');
  assert.match(result.output, /unfinished maintenance/u);
  assert.equal(result.calls.some(isRollback), false);
  assert.equal(result.locked, true);
}

function assertAddedHome(result: Awaited<ReturnType<typeof updateFixture>>)
{
  const expected = { metadata: { name: 'home-computer-two', uid: 'new-home-id' } };
  assert.deepEqual(result.volumes[1], expected);
  assert.equal(result.locked, false);
}

async function keepsNewHomeAfterRestart()
{
  const result = await updateFixture(false, 'added-home');
  assert.equal(result.output, '');
  assert.equal(result.revision, '3');
  assert.equal(result.calls.some(isRollback), false);
  assertAddedHome(result);
}

async function rollsBackWithNewHome()
{
  const result = await updateFixture(true, 'added-home-failed-update');
  assert.match(result.output, /revision 2 was restored/u);
  assert.equal(result.revision, '2');
  assertAddedHome(result);
}

async function manuallyRollsBackWithNewHome()
{
  const result = await updateFixture(false, 'added-home-manual');
  assert.equal(result.output, '');
  assert.equal(result.revision, '2');
  assertAddedHome(result);
}

test('fleet update entry refuses populated and empty markers on an owned slot 2',
  refusesFleetUpdate);
test('fleet rollback entry refuses populated and empty markers on an owned slot 2',
  refusesFleetRollback);
test('the operator can update and roll back an owned slot 2 through both entrypoints',
  operatorCanUpdateAndRollbackSlotTwo);
test('a backup Job excluded by the update lock cannot prevent automatic rollback',
  rollsBackWithExcludedBackupJob);
test('manual recovery resumes the same saved update after a transient rollback error',
  resumesTheSavedRollback);
test('manual recovery refuses another update lock', refusesAnotherUpdatesLock);
test('a home created after restart does not fail the final update check', keepsNewHomeAfterRestart);
test('automatic rollback preserves a home created after restart', rollsBackWithNewHome);
test('manual rollback preserves a home created after the update', manuallyRollsBackWithNewHome);

const guardCases = [
  { condition: scannerMargin, message: /Cannot start the update.*rollback.*scanner approval/iu },
  { condition: 'computer-source', message: /computer source revision differs/u },
  { condition: 'tracked-chart', message: /Package command failed/u },
  { condition: 'backup-image', message: /backup used different package images/u },
  { condition: 'corrupt-backup', message: /Backup bytes differ/u },
  { condition: 'computer-labels', message: /Retained Sandbox belongs to another computer or assistant/u },
  { condition: 'computer-uid', message: /computer identity changed/u },
  { condition: 'home-owner', message: /home|PVC/u },
  { condition: 'running-image', message: /running computer image differs/u },
];
for (const guard of guardCases) {
  async function refusesUnsafeUpdate()
  {
    const result = await updateFixture(false, guard.condition);
    assert.match(result.output, guard.message);
    assert.equal(result.revision, '2');
    if (guard.condition === scannerMargin) {
      assert.equal(result.calls.some(isBackupVerification), false);
    }
  }
  test(`the update independently refuses ${guard.condition}`, refusesUnsafeUpdate);
}

for (const condition of ['wrong-context', 'wrong-namespace', 'wrong-revision', 'rollback-recovery']) {
  async function refusesUnsafeRollback()
  {
    const result = await updateFixture(false, condition);
    assert.match(result.output, /another installation|Select the revision|recovery installation/u);
    assert.equal(result.calls.some(isRollback), false);
    assert.equal(result.revision, '3');
  }
  test(`manual rollback independently refuses ${condition}`, refusesUnsafeRollback);
}

const expiredScannerRefusals = [
  { condition: 'expired-malformed-release', message: /Scanner release refused/u },
  { condition: 'expired-malformed-manifest', message: /Scanner release refused/u },
  { condition: 'expired-malformed-database', message: /Scanner release refused/u },
    { condition: 'expired-target-missing', message: /scanner/i },
  { condition: 'expired-backup', message: /backup/u },
  { condition: 'expired-old-layout', message: /scanner refresh settings/u },
  { condition: 'expired-unsplit-layout', message: /scanner refresh settings/u },
];
for (const guard of expiredScannerRefusals) {
  async function refusesMoreThanExpiry()
  {
    const result = await updateFixture(false, guard.condition);
    assert.match(result.output, guard.message);
    assert.equal(result.calls.some(isUpgrade), false);
    assert.equal(result.revision, '2');
  }
  test(`an expired scanner does not bypass ${guard.condition}`, refusesMoreThanExpiry);
}

for (const condition of ['expired-wrong-context', 'expired-wrong-slot', unapprovedApplication]) {
  async function refusesUnapprovedPilotTarget()
  {
    const options = { entry: true };
    const result = await updateFixture(false, condition, options);
    let expected = 'Package ownership differs from the recorded namespace\n';
    if (condition === unapprovedApplication) {
      expected = 'CI approval refused\n';
    }
    assert.equal(result.output, expected);
    assert.equal(result.calls.some(isUpgrade), false);
    assert.equal(result.revision, '2');
  }
  test(`the public update independently refuses ${condition}`, refusesUnapprovedPilotTarget);
}

async function expiredScannerCannotBypassFleetGuard()
{
  const options = { entry: true, fleet: 'fixture-task' };
  const result = await updateFixture(false, 'expired-valid-target', options);
  assert.match(result.output, /Fleet/u);
  assert.equal(result.calls.length, 0);
}
test('an expired installed scanner cannot bypass the fleet guard', expiredScannerCannotBypassFleetGuard);

function runsWarmUp(args: string[])
{
  return args.includes('infra/package/scheduled-backup-checkpoints.ts');
}

async function warmsUpdatedPackage()
{
  const result = await updateFixture(false);
  const warmUp = result.calls.findIndex(runsWarmUp);
  assert.ok(warmUp > 0, 'Wait for projections and dispatcher after applying the update');
  const upgrades = result.calls.filter(isUpgrade);
  for (const args of upgrades) {
    assert.ok(args.includes('--set-json'), 'Pull onto the current nodes during each update');
  }
  function createsBackup(args: string[])
  {
    return args.includes('create') && args.includes('--from=cronjob/pilot-backup');
  }
  const backups = result.calls.filter(createsBackup);
  assert.equal(backups.length, 2, 'Run the nightly backup with the new images as well');
  assert.equal(result.locked, false);
}

test('an updated package completes warm-up before returning ready', warmsUpdatedPackage);

async function refusesFailedUpdateWarmUp()
{
  const result = await updateFixture(false, 'warm-up-catch-up');
  assert.match(result.output, /Package warm-up failed during catch-up/u);
  assert.equal(result.revision, '3', 'Keep the new release for inspection');
  assert.equal(result.locked, false, 'Release the update lock before the nightly backup');
}
test('an update reports a failed warm-up instead of readiness', refusesFailedUpdateWarmUp);

async function namesFailedUpdatePull()
{
  const result = await updateFixture(false, 'pull-failed');
  const output = result.output.trim();
  const lines = output.split('\n');
  assert.match(lines.at(-1) ?? noMessage, /computer-image-prepull-0123456789ab \(JobFailed\)/u);
  assert.equal(result.revision, '2', 'Restore the previous release after a failed pull');
}
test('an update keeps the image-pull reason after restoring the release', namesFailedUpdatePull);

async function checksOwnershipWithoutWarmUp()
{
  const result = await updateFixture(false, 'ownership-without-warm-up');
  assert.equal(result.output, '');
  assert.equal(result.calls.some(isUpgrade), false);
}
test('package ownership checks do not load warm-up dependencies', checksOwnershipWithoutWarmUp);

function assertComputerVolumes(actual: PodVolumes, expected: PodVolumes)
{
  assert.deepEqual(actual.volumes, expected.volumes);
  assert.deepEqual(actual.containers[0]?.volumeMounts, expected.containers[0]?.volumeMounts);
}

async function replacesStaleComputerVolumes()
{
  const result = await updateFixture(false);
  assert.equal(result.output, '');
  assertComputerVolumes(result.computerPod, result.expectedPod);
  const claims = [{ metadata: { name: 'home' }, spec: { retained: true } }];
  assert.deepEqual(result.volumeClaimTemplates, claims);
  assert.equal(result.computerMode, 'Running');
}

async function updatesSuspendedComputerVolumes()
{
  const result = await updateFixture(false, 'suspended-computer');
  assert.equal(result.output, '');
  assertComputerVolumes(result.computerPod, result.expectedPod);
  assert.equal(result.computerMode, 'Suspended');
}

async function restoresVolumesWhenComputerIsNotReady()
{
  const result = await updateFixture(false, 'computer-not-ready');
  assert.match(result.output, /revision 2 was restored/u);
  assert.equal(result.revision, '2');
  assertComputerVolumes(result.computerPod, result.originalPod);
  const memberHome = {
    name: 'home', persistentVolumeClaim: { claimName: 'home-computer-one' },
  };
  const memberHomeMount = {
    name: 'home', mountPath: '/home/agent', subPath: 'member-home',
  };
  assert.deepEqual(result.computerPod.volumes[0], memberHome);
  assert.deepEqual(result.computerPod.containers[0]?.volumeMounts[0], memberHomeMount);
  const claims = [{ metadata: { name: 'home' }, spec: { retained: true } }];
  assert.deepEqual(result.volumeClaimTemplates, claims);
  assert.equal(result.computerMode, 'Running');
  assert.equal(result.locked, false);
}

test('the update replaces stale volumes and mounts while keeping the member home and claims',
  replacesStaleComputerVolumes);
test('the update also replaces volumes on a suspended computer without starting it',
  updatesSuspendedComputerVolumes);
test('a computer readiness failure rolls back its image, volumes and mounts',
  restoresVolumesWhenComputerIsNotReady);

async function failsWhenRunningComputerDoesNotResume()
{
  const result = await updateFixture(false, 'worker-does-not-resume');
  assert.match(result.output, /revision 2 was restored/u);
  assert.equal(result.revision, '2');
  assert.equal(result.computerMode, 'Running');
  assert.equal(result.locked, false);
}

test('an update cannot skip readiness while a previously running computer is still suspended',
  failsWhenRunningComputerDoesNotResume);

async function updatesComputerCreatedDuringBuild()
{
  const result = await updateFixture(false, 'computer-created-during-build');
  assert.equal(result.output, '');
  assert.equal(result.computerPods.length, 2);
  const expected = structuredClone(result.expectedPod);
  expected.volumes[0] = {
    name: 'home', persistentVolumeClaim: { claimName: 'home-computer-two' },
  };
  assertComputerVolumes(result.computerPods[1]!, expected);
}

test('a computer created during the image build receives the new volumes too',
  updatesComputerCreatedDuringBuild);


const modelModes: PackageModels[] = [
  { mode: stub },
  { mode: provider },
  { mode: provider, qualification: true },
];
for (const models of modelModes) {
  async function carriesEveryModelSetting()
  {
    let condition: string = models.mode;
    if (models.qualification) {
      condition = 'qualification';
    }
    const result = await updateFixture(false, condition);
    assert.equal(result.output, '');
    const expected = modelRuntimeSettings(models);
    for (const [name, value] of Object.entries(expected)) {
      const bytes = Buffer.from(value);
      const encoded = bytes.toString('base64');
      assert.equal(result.runtimeData[name], encoded, `Carry the fresh install setting ${name}`);
    }
    const originalCookie = result.originalRuntimeData['OIDC_COOKIE_SECRET'];
    assert.equal(result.runtimeData['OIDC_COOKIE_SECRET'], originalCookie);
    assert.equal(result.originalRuntimeData['MEMORY_MCP_UPSTREAM'], undefined);
    const upgrades = result.calls.filter(isUpgrade);
    for (const args of upgrades) {
      function selectsRuntime(argument: string)
      {
        return argument.startsWith('runtimeSettings=');
      }
      assert.ok(args.some(selectsRuntime), 'Both Helm steps must supply the shared runtime settings');
    }
  }
  const qualification = Boolean(models.qualification);
  const name = `the ${models.mode} update carries every fresh model setting (${qualification})`;
  test(name, carriesEveryModelSetting);
}

async function keepsOriginalSettingsForRollback()
{
  const result = await updateFixture(true);
  assert.match(result.output, /revision 2 was restored/u);
  assert.deepEqual(result.runtimeData, result.originalRuntimeData);
}
test('rollback keeps the previous runtime Secret unchanged', keepsOriginalSettingsForRollback);

for (const condition of ['expired-target-stale', expiryDuringBuild]) {
  async function refusesOnlyExpiredTarget()
  {
    const result = await updateFixture(false, condition);
    assert.equal(result.refusal?.message, 'Scanner release refused');
    assert.equal(result.output, 'Scanner release refused\n');
    assert.equal(result.calls.some(isUpgrade), false);
    assert.equal(result.revision, '2');
    const backedUp = result.calls.some(isBackupVerification);
    assert.equal(backedUp, condition === expiryDuringBuild);
  }
  test(`a valid installed approval cannot hide ${condition}`, refusesOnlyExpiredTarget);
}

async function refusesBeforeAnyPublicationOrMutation()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'expired-valid-target', options);
  assert.match(result.refusal?.publicMessage ?? noMessage, /Cannot start the update/u);
  assert.deepEqual(result.effects, [], 'Refuse before image publication or host preflight');
  function changesCluster(args: string[])
  {
    const mutations = ['create', 'patch', 'apply', 'scale', 'run', 'delete'];
    function changesResource(argument: string)
    {
      return mutations.includes(argument);
    }
    return args[0] === kubectlProgram && args.some(changesResource);
  }
  assert.equal(result.calls.some(changesCluster), false);
  assert.equal(result.calls.some(isBackupVerification), false);
  assert.equal(result.calls.some(isUpgrade), false);
}
test('the public update refuses impossible rollback before publication or any cluster change',
  refusesBeforeAnyPublicationOrMutation);

async function explainsSavedApprovalAndRecovery()
{
  const result = await updateFixture(false, 'expired-refreshed-scanner');
  assert.notEqual(result.servingScanner.approvedSha, result.savedScanner.approvedSha);
  const message = result.refusal?.publicMessage ?? noMessage;
  assert.match(message, /saved.*approval.*expired/iu);
  assert.match(message, /scanner-only refresh does not renew/iu);
  assert.match(message, /operator.*verified backup.*fresh installation/iu);
  assert.doesNotMatch(result.output, /Refresh the installed scanner before updating/u);
  assert.equal(result.calls.some(isBackupVerification), false);
  assert.equal(result.calls.some(isUpgrade), false);
}
test('a refreshed scanner does not renew the saved approval and the refusal names recovery',
  explainsSavedApprovalAndRecovery);

function createsPrivateSecret(args: string[])
{
  return args.includes('create') && args.includes('secret.json');
}

function selectsRevision(argument: string)
{
  return argument.startsWith('keyCheckRevision=');
}

function selectsApprovalRevision(argument: string)
{
  return argument.startsWith('personalApprovalRevision=');
}

function selectsApprovalFingerprint(argument: string)
{
  return /^personalApprovalFingerprint=[0-9a-f]{64}$/u.test(argument);
}

async function preservesHealthyRoles()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-healthy', options);
  assert.equal(result.revision, '3', result.output);
  assert.equal(result.calls.some(createsPrivateSecret), false);
  for (const upgrade of result.calls.filter(isUpgrade))
  {
    assert.equal(upgrade.some(selectsRevision), false);
    assert.equal(upgrade.some(selectsApprovalRevision), false);
    assert.ok(upgrade.some(selectsApprovalFingerprint));
  }
}

test('retain a healthy certificate outside the renewal window', preservesHealthyRoles);

async function renewsKeyChecks()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-renew', options);
  assert.equal(result.revision, '3', result.output);
  const writes = result.calls.filter(createsPrivateSecret);
  assert.equal(writes.length, 2);
  const upgrades = result.calls.filter(isUpgrade);
  assert.equal(upgrades.length, 2);
  const first = upgrades[0]!.find(selectsRevision);
  assert.ok(first);
  assert.match(first, /^keyCheckRevision=[0-9a-f]{24}$/u);
  assert.equal(upgrades[1]!.find(selectsRevision), first);
  for (const upgrade of upgrades)
  {
    assert.equal(upgrade.some(selectsApprovalRevision), false);
    assert.ok(upgrade.some(selectsApprovalFingerprint));
  }
  const suffix = first.slice('keyCheckRevision='.length);
  for (const name of ['gateway-key-check-server', 'gateway-key-check-agent-gateway'])
    assert.ok(result.rendered.includes('secretName: ' + name + '-' + suffix));
  assert.doesNotMatch(result.output + result.diagnostics + result.rendered, /BEGIN .*PRIVATE KEY/u);
}

test('pin one versioned key check pair across both Helm upgrade steps', renewsKeyChecks);

async function restoresKeysOnFailure()
{
  const options = { entry: true };
  const rollbacks = [
    { fail: true, scenario: 'key-check-automatic' },
    { fail: false, scenario: 'key-check-manual' },
  ];
  for (const { fail, scenario } of rollbacks)
  {
    const result = await updateFixture(fail, scenario, options);
    assert.equal(result.revision, '2', result.output);
    assert.equal(result.calls.some(isRollback), true);
    assert.ok(result.rendered.includes('secretName: gateway-key-check-server\n'));
    assert.ok(result.rendered.includes('secretName: gateway-key-check-agent-gateway\n'));
    assert.equal(result.calls.filter(createsPrivateSecret).length, 4);
    assert.ok(result.rendered.includes('secretName: personal-key-approval-agent-gateway\n'));
    assert.ok(result.rendered.includes('secretName: personal-key-approval-approver\n'));
    assert.doesNotMatch(result.rendered, /secretName: personal-key-approval-\S+-[0-9a-f]{24}/u);
  }
}

test('key check renewal keeps the previous roles for manual and automatic rollback',
  restoresKeysOnFailure);

async function refusesLostRollbackKeys()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-lost-before-rollback', options);
  assert.equal(result.revision, '3', result.output);
  assert.equal(result.calls.some(isRollback), false);
  assert.match(result.output, /key check/u);
}

test('key check renewal refuses a rollback with a missing original role', refusesLostRollbackKeys);

async function resumesPreparedUpgrade()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-prepared', options);
  assert.equal(result.revision, '3', result.output);
  assert.equal(result.calls.some(createsPrivateSecret), false);
  const upgrades = result.calls.filter(isUpgrade);
  assert.equal(upgrades.length, 2);
  for (const upgrade of upgrades)
  {
    assert.ok(upgrade.some(selectsRevision));
    assert.ok(upgrade.some(selectsApprovalRevision));
  }
}

test('resume a key check upgrade without issuing a second replacement', resumesPreparedUpgrade);

async function rechecksPreparedRoles()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-target-lost', options);
  assert.equal(result.revision, '2', result.output);
  assert.equal(result.calls.some(isUpgrade), false);
  assert.match(result.output, /key check/u);
  assert.equal(result.locked, false);
}

test('a key check upgrade rechecks both roles after the Computer build', rechecksPreparedRoles);

async function rejectsForeignStaging()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-foreign-stage', options);
  assert.equal(result.revision, '2', result.output);
  assert.equal(result.calls.some(isUpgrade), false);
  assert.equal(result.calls.some(createsPrivateSecret), false);
  assert.match(result.output, /key check/u);
}

test('a key check upgrade refuses a foreign pair under the next names', rejectsForeignStaging);

async function renewsOnlyApproval()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-approval-only', options);
  assert.equal(result.revision, '3', result.output);
  const writes = result.calls.filter(createsPrivateSecret);
  assert.equal(writes.length, 2);
  const upgrades = result.calls.filter(isUpgrade);
  assert.equal(upgrades.length, 2);
  const revision = upgrades[0]!.find(selectsApprovalRevision);
  const fingerprint = upgrades[0]!.find(selectsApprovalFingerprint);
  assert.ok(revision && fingerprint);
  assert.match(revision, /^personalApprovalRevision=[a-f0-9]{24}$/u);
  for (const upgrade of upgrades)
  {
    assert.equal(upgrade.find(selectsApprovalRevision), revision);
    assert.equal(upgrade.find(selectsApprovalFingerprint), fingerprint);
    assert.equal(upgrade.some(selectsRevision), false);
  }
  const suffix = revision.slice('personalApprovalRevision='.length);
  for (const role of ['agent-gateway', 'approver'])
  {
    const original = `secretName: personal-key-approval-${role}`;
    assert.ok(result.rendered.includes(`${original}-${suffix}\n`));
    assert.equal(result.rendered.includes(`${original}\n`), false);
  }
  assert.doesNotMatch(result.output + result.diagnostics + result.rendered, /BEGIN .*PRIVATE KEY/u);
}

test('renew only the approval pair and mount its exact new revision', renewsOnlyApproval);

async function requiresApprovalOnRollback()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-approval-lost-before-rollback', options);
  assert.equal(result.revision, '3', result.output);
  assert.equal(result.calls.some(isRollback), false);
  assert.match(result.output, /key check/u);
}

test('missing approval identities block rollback to the affected release', requiresApprovalOnRollback);

async function requiresApprovalAfterBuild()
{
  const options = { entry: true };
  const result = await updateFixture(false, 'key-check-approval-target-lost', options);
  assert.equal(result.revision, '2', result.output);
  assert.equal(result.calls.some(isUpgrade), false);
  assert.match(result.output, /key check/u);
  assert.equal(result.locked, false);
}

test('check both approval roles again after the Computer build', requiresApprovalAfterBuild);
