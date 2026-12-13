import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applicationApprovalFixture } from './application-approval-fixture.mjs';
import { scannerApprovalFixture } from '../clamav/approval-fixture.mjs';

const digest = 'sha256:' + 'a'.repeat(64);
const reviewedImage = `k3d-ocn-registry:5000/opencrane/package@${digest}`;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'package-preflight-'));
  const values = {
    chartVersion: '0.1.0',
    images: { server: reviewedImage },
    secrets: { runtime: 'runtime-settings' },
    exposure: { ingress: false, loadBalancer: false, funnel: false },
  };
  const review = { chartVersion: '0.1.0', images: { server: reviewedImage } };
  return { directory, values, review };
}

function check(values, review, directory, env) {
  if (!env) {
    const approvedImage = `k3d-ocn-registry:5000/opencrane/package@${digest}`;
    env = applicationApprovalFixture(directory, approvedImage).env;
  }
  const valuesFile = join(directory, 'values.json');
  const reviewFile = join(directory, 'review.json');
  writeFileSync(valuesFile, JSON.stringify(values));
  writeFileSync(reviewFile, JSON.stringify(review));
  return spawnSync('node', ['infra/package/preflight.mjs', valuesFile, reviewFile], {
    encoding: 'utf8', env,
  });
}

function reviewedImagePasses() {
  const { directory, values, review } = fixture();
  try {
    assert.equal(check(values, review, directory).status, 0);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('a reviewed digest and named secret pass', reviewedImagePasses);

function enableCluster(values) {
  values.natsCluster = { enabled: true, renderOnly: true };
}

function removePin(values) { delete values.images.server; }
function useMutableImage(values) { values.images.server = 'registry.local/server:latest'; }
function useUnreviewedImage(values) { values.images.server = `registry.local/other@${digest}`; }
function removeSecret(values) { delete values.secrets.runtime; }
function enableIngress(values) { values.exposure.ingress = true; }
function enableLoadBalancer(values) { values.exposure.loadBalancer = true; }
function enableFunnel(values) { values.exposure.funnel = true; }
function removeChartVersion(values) { delete values.chartVersion; }

const refusals = [
  ['cluster without R3 runtime support', enableCluster, /Unsupported NATS cluster setting/u],
  ['missing pin', removePin, /Missing immutable image pin/u],
  ['mutable image', useMutableImage, /Missing immutable image pin/u],
  ['unreviewed image', useUnreviewedImage, /absent from the reviewed list/u],
  ['missing secret', removeSecret, /Missing Kubernetes secret/u],
  ['public ingress', enableIngress, /Public ingress/u],
  ['LoadBalancer', enableLoadBalancer, /Public ingress/u],
  ['Funnel', enableFunnel, /Public ingress/u],
  ['missing chart version', removeChartVersion, /Chart version differs/u],
];

for (const [name, change, expected] of refusals) {
  function verifyRefusal() {
    const { directory, values, review } = fixture();
    try {
      change(values);
      const result = check(values, review, directory);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, expected);
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
  test(`${name} fails before installation`, verifyRefusal);
}

function refusesImageReviewedOnlyForAnotherRole() {
  const { directory, values, review } = fixture();
  review.images.computer = `registry.local/computer@sha256:${'b'.repeat(64)}`;
  values.images.computer = review.images.server;
  try {
    const result = check(values, review, directory);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Image is absent from the reviewed list: computer/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('a digest reviewed for a different role cannot be used for the computer',
  refusesImageReviewedOnlyForAnotherRole);

function cnpgFixture() {
  const setup = fixture();
  setup.values.images.postgres = `registry.local/cnpg-postgres:17.6@${digest}`;
  setup.review.images.postgres = setup.values.images.postgres;
  setup.values.postgres = {
    mode: 'cnpg', operatorContract: '1.30',
    superuserSecret: 'cnpg-superuser', applicationSecret: 'cnpg-projection',
  };
  setup.review.cnpg = { operatorContract: '1.30', image: setup.values.images.postgres };
  return setup;
}

function reviewedCnpgPasses() {
  const { directory, values, review } = cnpgFixture();
  try {
    const result = check(values, review, directory);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('CNPG needs its own reviewed image compatibility contract', reviewedCnpgPasses);

function removeCnpgReview(values, review) {
  delete review.cnpg;
}
function changeCnpgReview(values, review) {
  review.cnpg.image = reviewedImage;
}
function changeCnpgContract(values, review) {
  review.cnpg.operatorContract = 'unknown';
}
function useRetiredCnpgContract(values, review) {
  values.postgres.operatorContract = '1.28';
  review.cnpg.operatorContract = '1.28';
}
function removeCnpgContract(values) {
  delete values.postgres.operatorContract;
}
function removeCnpgSuperuser(values) {
  delete values.postgres.superuserSecret;
}
function removeCnpgApplication(values) {
  delete values.postgres.applicationSecret;
}
function wrongCnpgCredentialShape(values) {
  values.postgres.POSTGRES_PASSWORD = 'test-only';
}
function reuseCnpgCredentials(values) {
  values.postgres.applicationSecret = values.postgres.superuserSecret;
}
function mutableCnpgImage(values) {
  values.images.postgres = 'registry.local/postgres:latest';
}

const cnpgRefusals = [
  ['missing CNPG image review', removeCnpgReview, /CNPG image compatibility is not reviewed/u],
  ['wrong CNPG image review', changeCnpgReview, /CNPG image compatibility is not reviewed/u],
  ['wrong reviewed operator', changeCnpgContract, /CNPG image compatibility is not reviewed/u],
  ['missing operator contract', removeCnpgContract, /Unsupported CNPG operator contract/u],
  ['retired operator contract', useRetiredCnpgContract, /Unsupported CNPG operator contract/u],
  ['missing superuser reference', removeCnpgSuperuser, /Missing Kubernetes secret name/u],
  ['missing application reference', removeCnpgApplication, /Missing Kubernetes secret name/u],
  ['legacy credential shape', wrongCnpgCredentialShape, /Unsupported PostgreSQL setting/u],
  ['shared credentials', reuseCnpgCredentials, /Separate CNPG credential references/u],
  ['mutable CNPG image', mutableCnpgImage, /Missing immutable image pin/u],
  ['public CNPG exposure', enableIngress, /Public ingress/u],
];
for (const [name, change, expected] of cnpgRefusals) {
  function refusesUnreviewedCnpg() {
    const { directory, values, review } = cnpgFixture();
    try {
      change(values, review);
      const result = check(values, review, directory);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, expected);
      assert.doesNotMatch(result.stderr, /test-only/u);
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
  test(`${name} refuses before installation`, refusesUnreviewedCnpg);
}

function clusterSettings(values, review) {
  values.natsCluster = { enabled: true, renderOnly: false, routeCASecret: 'routes',
    peerCertificateSecrets: ['route-zero', 'route-one', 'route-two'] };
  values.images.web = values.images.server;
  review.images.web = values.images.web;
  review.natsCluster = { replicas: 3, server: values.images.server, web: values.images.web,
    sourceRevision: 'a'.repeat(40) };
}
for (const revision of [undefined, '', 'main', 'a'.repeat(39)]) {
  function missingSourceRefuses() {
    const { directory, values, review } = fixture();
    try {
      clusterSettings(values, review);
      review.natsCluster.sourceRevision = revision;
      const result = check(values, review, directory);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /NATS cluster image compatibility is not reviewed/u);
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
  test(`R3 review refuses invalid source revision ${String(revision)}`, missingSourceRefuses);
}
function clusterPreflightBeforePreparation() {
  const { directory, values, review } = fixture();
  try {
    clusterSettings(values, review);
    const result = check(values, review, directory);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('reviewed R3 settings pass before any route objects exist', clusterPreflightBeforePreparation);

function oldImageStillRefuses() {
  const { directory, values } = fixture();
  try {
    const review = JSON.parse(readFileSync('infra/package/reviewed-images.json', 'utf8'));
    values.images = review.images;
    values.chartVersion = review.chartVersion;
    for (const name of review.requiredSecrets) values.secrets[name] = name.toLowerCase();
    values.natsCluster = { enabled: true, renderOnly: false, routeCASecret: 'routes',
      peerCertificateSecrets: ['route-zero', 'route-one', 'route-two'] };
    const result = check(values, review, directory);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /NATS cluster image compatibility is not reviewed/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('the shipped image still has no R3 compatibility approval', oldImageStillRefuses);

function packagePromotionRefusals() {
  const result = spawnSync('python3', ['infra/package/licences.test.py'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}
test('package licence and image promotion refusals pass', packagePromotionRefusals);

for (const mode of ['cnpg', 'standalone']) {
  for (const backup of [{ enabled: true, renderOnly: true }, { enabled: false }, null]) {
    function backupInstallStaysClosed() {
      const { directory, values, review } = cnpgFixture();
      try {
        values.postgres.mode = mode;
        values.postgres.backup = backup;
        const result = check(values, review, directory);
        assert.notEqual(result.status, 0);
        assert.equal(result.stderr.trim(), 'CNPG backup installation is not enabled');
        assert.equal(result.stdout, '');
      } finally {
        rmSync(directory, { recursive: true });
      }
    }
    test(`preflight refuses ${mode} backup settings ${JSON.stringify(backup)}`,
      backupInstallStaysClosed);
  }
}

for (const mode of ['cnpg', 'standalone']) {
  for (const recovery of [{ enabled: true, renderOnly: true }, { enabled: false }, null]) {
    function recoveryInstallStaysClosed() {
      const { directory, values, review } = cnpgFixture();
      try {
        values.postgres.mode = mode;
        values.postgres.recovery = recovery;
        const result = check(values, review, directory);
        assert.notEqual(result.status, 0);
        assert.equal(result.stderr.trim(), 'CNPG recovery installation is not enabled');
        assert.equal(result.stdout, '');
      } finally {
        rmSync(directory, { recursive: true });
      }
    }
    test(`preflight refuses ${mode} recovery settings ${JSON.stringify(recovery)}`,
      recoveryInstallStaysClosed);
  }
}

function differentApprovedScannerHashRefuses() {
  const { directory, values, review } = fixture();
  try {
    review.scanner = { approvedSha: 'a'.repeat(64) };
    values.scanner = { approvedSha: 'b'.repeat(64) };
    const result = check(values, review, directory);
    assert.notEqual(result.status, 0);
    assert.equal(result.stderr.trim(), 'Scanner manifest is absent from the reviewed release');
    values.scanner = { ...review.scanner };
    assert.notEqual(check(values, review, directory).status, 0,
      'A matching local hash without an approved image cannot grant approval');
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('preflight refuses a different well-formed approved scanner hash',
  differentApprovedScannerHashRefuses);

async function localScannerApprovalRefuses() {
  const { directory, values, review } = fixture();
  try {
    review.images.scanner = `registry.local/scanner@${digest}`;
    const bin = join(directory, 'bin');
    await scannerApprovalFixture(bin, review);
    values.images.scanner = review.images.scanner;
    values.scanner = { ...review.scanner };
    const noJob = `#!/bin/sh
printf '%s' '{"workflow_runs":[]}'
`;
    writeFileSync(join(bin, 'gh'), noJob, { mode: 0o700 });
    const env = applicationApprovalFixture(directory, reviewedImage, { scanner: true }).env;
    const result = check(values, review, directory, env);
    assert.notEqual(result.status, 0,
      'Matching builder-written review and values must never approve a scanner');
    assert.match(result.stderr, /Scanner CI approval refused/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('preflight refuses builder-written scanner approval without a CI output',
  localScannerApprovalRefuses);

async function jobOutputPasses() {
  const { directory, values, review } = fixture();
  try {
    review.images.scanner = `k3d-ocn-registry:5000/opencrane/scanner@${digest}`;
    const bin = join(directory, 'bin');
    await scannerApprovalFixture(bin, review);
    values.images.scanner = review.images.scanner;
    values.scanner = { ...review.scanner };
    const env = applicationApprovalFixture(directory, reviewedImage, { scanner: true }).env;
    assert.equal(check(values, review, directory, env).status, 0);
    values.scanner.approvedSha = 'f'.repeat(64);
    review.scanner.approvedSha = values.scanner.approvedSha;
    const forged = check(values, review, directory, env);
    assert.notEqual(forged.status, 0);
    assert.match(forged.stderr, /Scanner manifest is absent from the reviewed release/u);
    values.scanner = { ...review.scanner };
    values.images.scanner = `registry.local/scanner@${digest}`;
    review.images.scanner = values.images.scanner;
    const wrongImage = check(values, review, directory, env);
    assert.notEqual(wrongImage.status, 0);
    assert.match(wrongImage.stderr, /Image is absent from the reviewed list: scanner/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
}
test('preflight accepts the CI output and refuses matching locally replaced approvals',
  jobOutputPasses);

function publicFixture() {
  const setup = fixture();
  setup.values.exposure.public = {
    enabled: true, host: 'pilot.example.test', tlsSecret: 'pilot-tls',
  };
  setup.settings = {
    OIDC_EXPECTED_ORG_ID: 'test-organisation', NODE_ENV: 'production',
    OIDC_COOKIE_SECURE: 'true', OIDC_REDIRECT_URI: 'https://pilot.example.test/auth/callback',
  };
  return setup;
}

function checkPublic(setup) {
  const file = join(setup.directory, 'public-settings.json');
  writeFileSync(file, JSON.stringify(setup.settings), { mode: 0o600 });
  const approved = applicationApprovalFixture(setup.directory, reviewedImage);
  const env = { ...approved.env, PACKAGE_PUBLIC_SETTINGS_FILE: file };
  return check(setup.values, setup.review, setup.directory, env);
}

function admitsHardenedSettings() {
  const setup = publicFixture();
  try {
    const result = checkPublic(setup);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(setup.directory, { recursive: true });
  }
}
test('explicit public-address mode accepts private production sign-in settings', admitsHardenedSettings);

const publicRefusals = [
  ['missing organisation', 'OIDC_EXPECTED_ORG_ID', undefined],
  ['blank organisation', 'OIDC_EXPECTED_ORG_ID', '   '],
  ['missing production mode', 'NODE_ENV', undefined],
  ['development mode', 'NODE_ENV', 'development'],
  ['insecure cookie', 'OIDC_COOKIE_SECURE', 'false'],
  ['missing secure cookie', 'OIDC_COOKIE_SECURE', undefined],
  ['HTTP redirect', 'OIDC_REDIRECT_URI', 'http://pilot.example.test/auth/callback'],
  ['another host', 'OIDC_REDIRECT_URI', 'https://another.example.test/auth/callback'],
  ['redirect suffix', 'OIDC_REDIRECT_URI', 'https://pilot.example.test/auth/callback/'],
  ['extra identities', 'OIDC_EXTRA_IDENTITIES', 'private-canary'],
  ['empty extra identities', 'OIDC_EXTRA_IDENTITIES', ''],
  ['development owner', 'DEV_OWNER_EMAIL', 'private-canary'],
  ['empty development owner', 'DEV_OWNER_EMAIL', ''],
];
for (const [name, field, value] of publicRefusals) {
  function refusesPublicSettings() {
    const setup = publicFixture();
    try {
      if (value === undefined) delete setup.settings[field];
      else setup.settings[field] = value;
      const result = checkPublic(setup);
      assert.equal(result.status, 1);
      assert.match(result.stderr, new RegExp(field, 'u'));
      assert.doesNotMatch(result.stderr, /private-canary/u);
    } finally {
      rmSync(setup.directory, { recursive: true });
    }
  }
  test(`public address refuses ${name} before Helm`, refusesPublicSettings);
}

for (const flag of ['ingress', 'loadBalancer', 'funnel']) {
  function keepsLegacyRefusal() {
    const setup = publicFixture();
    try {
      setup.values.exposure[flag] = true;
      const result = checkPublic(setup);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /Public ingress, LoadBalancer and Funnel are refused/u);
    } finally {
      rmSync(setup.directory, { recursive: true });
    }
  }
  test(`public-address choice does not admit legacy ${flag}`, keepsLegacyRefusal);
}

const addressRefusals = [
  ['missing hostname', 'host', undefined, /plain DNS name/u],
  ['scheme in hostname', 'host', 'https://pilot.example.test', /plain DNS name/u],
  ['port in hostname', 'host', 'pilot.example.test:443', /plain DNS name/u],
  ['IP address', 'host', '127.0.0.1', /plain DNS name/u],
  ['wildcard', 'host', '*.example.test', /plain DNS name/u],
  ['missing TLS reference', 'tlsSecret', undefined, /TLS secret name/u],
  ['invalid TLS reference', 'tlsSecret', 'private/secret', /TLS secret name/u],
  ['implicit choice', 'enabled', 'true', /explicit enabled choice/u],
];
for (const [name, field, value, expected] of addressRefusals) {
  function refusesAddress() {
    const setup = publicFixture();
    try {
      setup.values.exposure.public[field] = value;
      const result = checkPublic(setup);
      assert.equal(result.status, 1);
      assert.match(result.stderr, expected);
    } finally {
      rmSync(setup.directory, { recursive: true });
    }
  }
  test(`public address refuses ${name}`, refusesAddress);
}

function refusesMissingPrivateSettings() {
  const setup = publicFixture();
  try {
    const env = applicationApprovalFixture(setup.directory, reviewedImage).env;
    delete env.PACKAGE_PUBLIC_SETTINGS_FILE;
    const result = check(setup.values, setup.review, setup.directory, env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Public sign-in settings file is unavailable or invalid/u);
    assert.doesNotMatch(result.stderr, /TypeError|undefined|ENOENT/u);
  } finally {
    rmSync(setup.directory, { recursive: true });
  }
}
test('public address refuses absent private settings without exposing dependency output',
  refusesMissingPrivateSettings);

function refusesInvalidValuesArguments(argumentsList, environmentValue) {
  const environment = { ...process.env, DEV_STACK_ID: '1' };
  delete environment.PACKAGE_VALUES_FILE;
  if (environmentValue !== undefined) {
    environment.PACKAGE_VALUES_FILE = environmentValue;
  }
  const result = spawnSync(process.execPath, ['--experimental-strip-types',
    'infra/package/prepare.ts', ...argumentsList], { env: environment, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr,
    'Package secret preparation failed during values arguments (invalid_values_arguments)\n');
}

function refusesDuplicateValuesSources() {
  refusesInvalidValuesArguments(['/private/values.json'], '/private/values.json');
}

test('preparation names duplicate values arguments without printing the private path',
  refusesDuplicateValuesSources);

function refusesMissingValuesPath() {
  refusesInvalidValuesArguments([], undefined);
}

test('preparation names a missing values argument before preflight', refusesMissingValuesPath);

function refusesExtraValuesArguments() {
  refusesInvalidValuesArguments(['/private/values.json', '/private/extra.json'], undefined);
}

test('preparation names extra values arguments before preflight', refusesExtraValuesArguments);

for (const mode of ['stub', 'provider']) {
  function acceptsModelsMode() {
    const { directory, values, review } = fixture();
    values.models = { mode };
    try {
      const result = check(values, review, directory);
      assert.equal(result.status, 0, result.stderr);
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
  test(`preflight accepts models mode ${mode}`, acceptsModelsMode);
}

for (const models of [null, [], {}, { mode: 'unknown' }, { mode: 'provider', key: 'private-canary' }]) {
  function refusesModelsSettings() {
    const { directory, values, review } = fixture();
    values.models = models;
    try {
      const result = check(values, review, directory);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Unsupported models setting/u);
      assert.doesNotMatch(result.stderr, /private-canary/u);
    } finally {
      rmSync(directory, { recursive: true });
    }
  }
  test(`preflight refuses models settings ${JSON.stringify(models)}`, refusesModelsSettings);
}

test('only accepts a dedicated ChatGPT Secret name on live provider installations', () => {
  const setup = publicFixture();
  const { directory, values, review } = setup;
  try {
    const configured = { mode: 'provider', chatGptLinkSecret: 'approved-sign-in' };
    values.models = configured;
    const valid = checkPublic(setup);
    const local = { ...values, exposure: { ...values.exposure, public: { enabled: false } } };
    assert.match(check(local, review, directory).stderr, /ChatGPT linking requires HTTPS/u);
    assert.equal(valid.status, 0, valid.stderr);
    for (const extra of [{ mode: 'stub' }, { qualification: true },
      { chatGptLinkSecret: values.secrets.runtime }, { chatGptLinkSecret: 'package-sign-in' }, { chatGptLinkSecret: '/private/path' },
      { chatGptLinkSecret: { clientSecret: 'private-canary' } }]) {
      const result = check({ ...values, models: { ...configured, ...extra } }, review, directory);
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /ChatGPT/u);
      assert.doesNotMatch(result.stderr, /private-canary|private\/path/u);
    }
    const restored = { ...values, pilotRestore: { enabled: true, backupId: 'restored' } };
    assert.match(check(restored, review, directory).stderr, /ChatGPT/u);
  } finally {
    rmSync(directory, { recursive: true });
  }
});
