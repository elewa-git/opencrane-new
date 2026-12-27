/** @file Verify the target and coordinate Helm operations for the installation owned by this slot. */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual, promisify } from 'node:util';

import type { PackageOwner, JobCondition, RevisionState } from './packaged.types.ts';
import type { PackageReview } from './package-review.ts';
import { directory, root } from './config.ts';
import { readBoundedText } from './bounded-input.ts';
import {
  bootstrapJob, clusterNodes, clusterOwner, gatewayService, helmHistory,
  helmReleases, helmSecret, packageNamespace, packageOwner, packageRecord,
  packageSecret, publicResources,
} from './package-record.validator.ts';
import { installedSettings, packageReview, packageSettings } from './package-settings.validator.ts';
import { commandTimeout, type CommandLimits } from './command-limits.ts';
import { secondary, stackId } from './identity.ts';
import { targetConnection, targetRecorded } from './target.ts';
import { checkCnpgInstallation } from './cnpg.ts';
import { checkPackageHosts, type HostCheckOptions } from './package-hosts.ts';
import { computerImagePullRefusal } from './package-error.ts';
import { checkComputerPullCoverage, computerPullArguments, computerPullNodes,
  computerPullProcessTimeout } from './computer-image-pull.ts';
import { checkPublicSettings, type PublicPackageValues } from '../package/public-settings.mjs';
import { checkNatsInputs } from '../package/check-nats-inputs.ts';
import { requireFleetStandInProvider, requirePilotOperator } from './journey-guard.ts';

import { immutableSecret } from '../package/immutable-secret.ts';
import type { KeyCheckRelease } from '../package/key-check-secrets.types.ts';
import { checkChatGptSecret, checkModelSecrets, rejectSharedKeyChecks }
  from '../package/model-settings.ts';
import { PackageMode, type PackageModels } from '../package/model-settings.types.ts';

const commandTimeoutMs = 120_000;
const commandOutputBytes = 1_048_576;
const bootstrapDeadlineMs = 600_000;
const bootstrapPollMs = 2000;
const deploymentTimeoutMs = 240_000;
const storageTimeoutMs = 150_000;
const helm = 'helm';
const chartChanges = ['install', 'upgrade'];
const noArgument = '';
const missingTarget = 'Package target changed';
const runtimeSettings = 'runtime';
const runtimeFiles = 'runtimeFiles';
const bootstrapSecret = 'bootstrap';
const defaultContext = 'k3d-ocn';
const readyCondition = 'Ready';
const trueCondition = 'True';
const completeCondition = 'Complete';
const failedCondition = 'Failed';
const preventScheduling = 'NoSchedule';
const forceEviction = 'NoExecute';
const databaseImageField = 'imageName';
const gatewayApi = 'gateways.gateway.networking.k8s.io';
const ResourceKind = {
  Ingress: 'Ingress',
  Gateway: 'Gateway',
  Service: 'Service',
} as const;
const privateService = 'ClusterIP';
const servingRevision = 'deployed';
const pendingPrefix = 'pending-';
const clusterSize = 3;
const secretEncoding = 'base64';

const execute = promisify(execFile);
const absentFile = 'ENOENT';
const namespace = `opencrane-package-${stackId}`;
const release = `opencrane-package-${stackId}`;
const recordFile = `${directory}/package-owner.json`;
const chartDirectory = resolve(root, 'infra/package/chart');
const installIdLabel = 'opencrane.dev/install-id';
const secretKeys: Record<string, string[]> = {
  runtime: ['NATS_URL', 'DATABASE_URL', 'SILO_ID', 'OIDC_ISSUER_URL',
    'OIDC_CLIENT_ID', 'OIDC_REDIRECT_URI', 'OIDC_COOKIE_SECRET',
    'OIDC_CLIENT_SECRET_ENV_VAR',
    'OIDC_EXPECTED_ORG_ID', 'OPENFGA_API_URL', 'OPENFGA_STORE_ID', 'OPENFGA_MODEL_ID',
    'PROJECTION_DATABASE_URL', 'HANDLER_DATABASE_URL', 'OWNER_BOOTSTRAP_READY',
    'MODEL_JWKS_FILE', 'PACKAGE_OWNER_SUBJECT', 'DEV_OWNER_EMAIL',
    'MINIO_URL', 'MINIO_CREDENTIALS_FILE', 'SCANNER_URL', 'SCANNER_CA_FILE',
  ],
  runtimeFiles: [
    'ca.crt', 'command.crt', 'command.key', 'command.seed',
    'projection.crt', 'projection.key', 'projection.seed',
    'dispatcher.crt', 'dispatcher.key', 'dispatcher.seed',
    'token-signing-key.pem', 'zitadel-client-secret',
    'model-jwks.json', 'scanner-ca.crt'],
  postgres: ['POSTGRES_PASSWORD'],
  nats: ['nats.conf', 'ca.crt', 'server.crt', 'server.key', 'NATS_LISTEN',
    'NATS_STORE_DIR', 'NATS_CA_FILE', 'NATS_CERT_FILE', 'NATS_KEY_FILE',
    'NATS_COMMAND_NKEY', 'NATS_PROJECTION_NKEY', 'NATS_DISPATCHER_NKEY',
    'NATS_COMPUTER_NKEY', 'NATS_GATEWAY_NKEY'],
  openfga: ['OPENFGA_DATASTORE_ENGINE', 'OPENFGA_DATASTORE_URI'],
  bootstrap: ['POSTGRES_ADMIN_URL', 'PROJECTION_PASSWORD', 'SERVER_PASSWORD',
    'DISPATCHER_PASSWORD', 'OPENFGA_PASSWORD'],
  objects: ['MINIO_ROOT_USER', 'MINIO_ROOT_PASSWORD'],
  scanner: ['signatures.json', 'release.json', 'server.key', 'server.crt', 'trust.json'],
};
const privateHosts: Record<string, string> = {
  NATS_URL: 'nats',
  DATABASE_URL: 'postgres',
  OPENFGA_API_URL: 'openfga',
  OPENFGA_DATASTORE_URI: 'postgres',
  PROJECTION_DATABASE_URL: 'postgres',
  HANDLER_DATABASE_URL: 'postgres',
  POSTGRES_ADMIN_URL: 'postgres',
  MODEL_DECISION_URL: 'server',
  MINIO_URL: 'objects',
  SCANNER_URL: 'scanner',
};

type Namespace = {
  metadata: { uid: string; annotations?: Record<string, string> };
};
type PackageValues = Parameters<typeof checkCnpgInstallation>[0] & PublicPackageValues & {
  images: Record<string, string>;
  natsCluster?: { enabled: boolean };
  pilotRestore?: { enabled: boolean; backupId: string };
  models?: PackageModels;
};
type ImmutablePackageSecret = ReturnType<typeof immutableSecret>;
type SecretData = { data?: Record<string, string> };
type ReleaseSecret = { metadata: { uid: string; labels?: Record<string, string> } };

/** Run one bounded installer command without exposing cluster credentials or program output. */
export async function command(program: string, args: string[], timeoutMs = commandTimeoutMs, cwd = root,
  limits: CommandLimits = {})
{
  if (program === helm && args.includes('--kube-context')) {
    const connection = await targetConnection(limits);
    const context = args[args.indexOf('--kube-context') + 1];
    if (connection.context !== context) {
      throw new Error(missingTarget);
    }
    if (connection.kubeconfig)
      args = ['--kubeconfig', connection.kubeconfig, ...args];
  }
  const env = { ...process.env };
  const configIndex = args.indexOf('--kubeconfig');
  if (configIndex !== -1) {
    env['KUBECONFIG'] = args[configIndex + 1];
    args = [...args.slice(0, configIndex), ...args.slice(configIndex + 2)];
  }
  try {
    const timeout = commandTimeout(timeoutMs, limits);
    const options = { cwd, env, timeout, signal: limits.signal, maxBuffer: commandOutputBytes };
    const result = await execute(program, args, options);
    commandTimeout(timeoutMs, limits);
    return result.stdout.trim();
  } catch (error) {
    if (program === helm && chartChanges.includes(args[0] ?? noArgument)) {
      const refusal = computerImagePullRefusal(error, namespace);
      if (refusal) {
        throw refusal;
      }
    }
    // Discard dependency output because it may contain credentials.
    throw new Error('Package command failed');
  }
}

/** Refuse a changed target before supplying the connection arguments for kubectl. */
async function connectionArgs(expectedContext?: string, limits: CommandLimits = {})
{
  const connection = await targetConnection(limits);
  if (expectedContext && connection.context !== expectedContext) {
    throw new Error(missingTarget);
  }
  const options = [`--context=${connection.context}`];
  if (connection.kubeconfig)
    options.push('--kubeconfig', connection.kubeconfig);
  return options;
}

/** Keep each Kubernetes request on the checked context and within its deadline. */
async function kubectl(args: string[], context?: string, timeoutMs = commandTimeoutMs,
  limits: CommandLimits = {})
{
  const options = await connectionArgs(context, limits);
  return command('kubectl', [...options, ...args], timeoutMs, root, limits);
}

/** Read the saved slot owner. Only a missing receipt means there is no recorded owner. */
async function readOwner()
{
  try {
    const text = await readBoundedText(recordFile);
    return packageRecord(text, packageOwner);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === absentFile)
      return undefined;
    throw error;
  }
}

/** Read the namespace identity, distinguishing an absent namespace from a failed lookup. */
async function getNamespace(context?: string, limits: CommandLimits = {})
{
  const output = await kubectl(['get', 'namespace', namespace, '--ignore-not-found', '-o', 'json'],
    context, commandTimeoutMs, limits);
  if (!output)
    return undefined;
  return packageRecord(output, packageNamespace);
}

/** Require the original namespace UID and the annotations for this checkout and slot. */
function ownedNamespace(found: Namespace, owner: PackageOwner)
{
  return found.metadata.uid === owner.namespaceUid &&
    found.metadata.annotations?.['opencrane.dev/worktree'] === owner.worktree &&
    found.metadata.annotations?.['opencrane.dev/slot'] === owner.slot;
}

/** Refresh the private slot receipt after confirming ownership or a change of release. */
async function saveOwner(owner: PackageOwner)
{
  owner.heartbeatAt = new Date().toISOString();
  await writeFile(recordFile, JSON.stringify(owner) + '\n', { mode: 0o600 });
}

/** Keep the slot claimed while its target or namespace may still be in use. */
export async function packagedSlotIsBusy()
{
  if (!secondary)
    return false;
  try {
    if (await targetRecorded())
      return true;
    const owner = await readOwner();
    const found = await getNamespace(owner?.context);
    if (!found)
      return false;
    if (owner?.worktree === root && ownedNamespace(found, owner))
      await saveOwner(owner);
    return true;
  } catch {
    // Keep the slot claimed when Kubernetes cannot prove that its resources are gone.
    return true;
  }
}

/** Allow only the checkout that claimed this secondary stack to manage its package. */
export async function requireOwner()
{
  if (!secondary)
    throw new Error('A package needs a secondary slot');
  const record = await readBoundedText(`${directory}/stack-owner`);
  if (!record.startsWith(`worktree=${root}\n`))
    throw new Error('This worktree does not own the slot');
}

/** Create the slot namespace, save its identity and prepare scanner inputs for installation. */
export async function preparePackage()
{
  await requireOwner();
  const { context } = await targetConnection();
  if (await getNamespace(context))
    throw new Error('Package namespace already exists');
  await kubectl(['create', 'namespace', namespace], context);
  const found = await getNamespace(context);
  if (!found)
    throw new Error('Package namespace was not created');
  await kubectl(['annotate', 'namespace', namespace,
    `opencrane.dev/worktree=${root}`, `opencrane.dev/slot=${stackId}`], context);
  const owner: PackageOwner = {
    worktree: root, slot: stackId, context, namespace,
    namespaceUid: found.metadata.uid, release, heartbeatAt: '',
  };
  await saveOwner(owner);
  await command('node', [resolve(root, 'infra/package/prepare-scanner.mjs'), directory]);
}

/** Recheck the slot, target and namespace before permitting a package operation. */
export async function verifyPackageOwner(limits: CommandLimits = {})
{
  commandTimeout(commandTimeoutMs, limits);
  await requireOwner();
  const owner = await readOwner();
  const { context } = await targetConnection(limits);
  if (!owner || owner.worktree !== root || owner.slot !== stackId ||
      owner.context !== context || owner.namespace !== namespace || owner.release !== release) {
    throw new Error('Package ownership differs from the recorded namespace');
  }
  const found = await getNamespace(context, limits);
  if (!found || !ownedNamespace(found, owner)) {
    throw new Error('Package ownership differs from the recorded namespace');
  }
  return owner;
}

/** Keep the private configuration path in the environment after verifying the original target. */
export async function packageConnectionArgs(owner: PackageOwner, limits: CommandLimits = {})
{
  const checked = await verifyPackageOwner(limits);
  if (checked.context !== owner.context || checked.namespaceUid !== owner.namespaceUid) {
    throw new Error(missingTarget);
  }
  const connection = await targetConnection(limits);
  if (connection.context !== owner.context)
    throw new Error(missingTarget);
  const args = [`--context=${connection.context}`];
  const environment = { ...process.env };
  if (connection.kubeconfig)
    environment['KUBECONFIG'] = connection.kubeconfig;
  return { args, environment };
}

/** Recheck ownership before sending a command within the caller’s remaining time. */
export async function ownedKubectl(owner: PackageOwner, args: string[], timeoutMs?: number,
  signal?: AbortSignal, deadline?: number)
{
  // Keep dispatch delays and ownership checks inside the caller's original time limit.
  const limits: CommandLimits = { deadline: deadline ?? Date.now() + (timeoutMs ?? commandTimeoutMs) };
  if (signal) {
    limits.signal = signal;
  }
  await packageConnectionArgs(owner, limits);
  return kubectl(args, owner.context, timeoutMs, limits);
}

/** Keep the private directory out of command arguments by using a relative values filename. */
function valuesLocation(valuesFile: string)
{
  const absoluteFile = resolve(root, valuesFile);
  return { directory: dirname(absoluteFile), name: basename(absoluteFile) };
}

/** Apply preflight to the selected image pins and check the chart version before rendering. */
async function readReviewedValues(valuesFile: string)
{
  const reviewFile = resolve(root, 'infra/package/reviewed-images.json');
  const location = valuesLocation(valuesFile);
  // Run inside the values directory so its private host path stays out of child arguments.
  await command('node', [resolve(root, 'infra/package/preflight.mjs'),
    location.name, reviewFile], commandTimeoutMs, location.directory);
  const values = packageRecord(await readFile(valuesFile, 'utf8'), packageSettings);
  const review = packageRecord(await readFile(reviewFile, 'utf8'), packageReview);
  // Use only pins that preflight has checked against successful exact-source CI output.
  // Keep all other roles bound to their fixed reviewed images during rendering.
  for (const role of ['scanner', 'server', 'web']) {
    review.images[role] = values.images[role]!;
  }
  const chart = await readFile('infra/package/chart/Chart.yaml', 'utf8');
  const version = chart.match(/^version:\s*["']?([^"'\s]+)["']?\s*$/mu)?.[1];
  if (version !== review.chartVersion)
    throw new Error('Chart version is not reviewed');
  return { values, review };
}

/** Select required fields for local or public sign-in before checking a named Secret. */
function requiredSecretFields(name: string, tokenBootstrap: boolean)
{
  const fields = secretKeys[name] ?? [];
  if (!tokenBootstrap) {
    return fields;
  }
  const privateFields = ['DEV_OWNER_EMAIL', 'PACKAGE_OWNER_SUBJECT',
    'OIDC_CLIENT_SECRET_ENV_VAR', 'zitadel-client-secret'];
  /** Exclude local identity settings when the public installation uses token bootstrap. */
  function publicField(field: string): boolean
  {
    return !privateFields.includes(field);
  }
  const required = fields.filter(publicField);
  if (name === runtimeFiles) {
    required.push('bootstrap-token.json');
  }
  return required;
}

/** Decode a Kubernetes Secret field for an in-memory comparison. Never include it in output. */
function secretText(value: string)
{
  const bytes = Buffer.from(value, secretEncoding);
  return bytes.toString('utf8');
}

/** Require the selected credentials and check private hosts without printing Secret data. */
function checkSecretFields(name: string, stored: SecretData, tokenBootstrap = false)
{
  for (const key of requiredSecretFields(name, tokenBootstrap)) {
    if (!stored.data?.[key])
      throw new Error(`Required secret field is absent: ${name}.${key}`);
  }
  if (tokenBootstrap && name === runtimeFiles && stored.data?.['zitadel-client-secret']) {
    throw new Error('Public sign-in refuses a credential in shared runtime files');
  }
  if (!tokenBootstrap && name === runtimeSettings) {
    const encodedName = stored.data!['OIDC_CLIENT_SECRET_ENV_VAR']!;
    const decoded = secretText(encodedName);
    const secretName = decoded.trim();
    if (!/^[A-Z][A-Z0-9_]*$/u.test(secretName) || !stored.data?.[secretName]) {
      throw new Error('OIDC client secret reference is absent');
    }
  }
  // Read secret bytes only in memory; report field names, never endpoint credentials.
  for (const [key, expectedHost] of Object.entries(privateHosts)) {
    if (!stored.data?.[key])
      continue;
    const address = secretText(stored.data[key]);
    let actualHost: string;
    try {
      actualHost = new URL(address).hostname;
    } catch {
      throw new Error(`Invalid private service endpoint: ${key}`);
    }
    if (actualHost !== expectedHost) {
      throw new Error(`Service endpoint must stay private: ${key}`);
    }
  }
}

/** Require both event-log replica settings to agree with the chart, including overrides. */
function checkReplicaSettings(name: string, stored: SecretData, values: PackageValues)
{
  if (name !== runtimeSettings && name !== bootstrapSecret) {
    return;
  }
  let replicas = '1';
  if (values.natsCluster?.enabled === true) {
    replicas = '3';
  }
  const bytes = Buffer.from(replicas);
  const expected = bytes.toString(secretEncoding);
  for (const key of ['NATS_REPLICAS', 'COMMAND_NATS_REPLICAS']) {
    const encoded = stored.data?.[key];
    // Require runtime settings even when bootstrap supplies its own overrides.
    if (name === bootstrapSecret && encoded === undefined) {
      continue;
    }
    if (encoded !== expected) {
      throw new Error('Invalid package NATS replica settings');
    }
  }
}

/** Require three distinct, owned and schedulable hosts before starting clustered NATS. */
async function checkClusterNodes(owner: PackageOwner)
{
  if (!await targetRecorded() || owner.context === defaultContext) {
    throw new Error('NATS cluster requires a recorded isolated target');
  }
  await packageConnectionArgs(owner);
  const text = await readBoundedText(`${directory}/target-owner.json`);
  const target = packageRecord(text, clusterOwner);
  const output = await kubectl(['get', 'nodes', '-o', 'json'], owner.context);
  const nodes = packageRecord(output, clusterNodes);
  const names = new Set<string>();
  const uids = new Set<string>();
  const hostnames = new Set<string>();
  for (const node of nodes.items) {
    if (!node.metadata.name || !node.metadata.uid ||
        target.nodes[node.metadata.name] !== node.metadata.uid ||
        node.metadata.labels?.['opencrane.dev/target-id'] !== target.id) {
      throw new Error('Target node ownership changed');
    }
    const hostname = node.metadata.labels?.['kubernetes.io/hostname'];
    let ready = false;
    for (const condition of node.status?.conditions ?? []) {
      if (condition.type === readyCondition && condition.status === trueCondition)
        ready = true;
    }
    for (const taint of node.spec?.taints ?? []) {
      if (taint.effect === preventScheduling || taint.effect === forceEviction)
        ready = false;
    }
    if (!ready || node.spec?.unschedulable || typeof hostname !== 'string' || !hostname)
      continue;
    names.add(node.metadata.name);
    uids.add(node.metadata.uid);
    hostnames.add(hostname);
  }
  if (nodes.items.length !== clusterSize || names.size !== clusterSize ||
      uids.size !== clusterSize || hostnames.size !== clusterSize) {
    throw new Error('NATS cluster needs three eligible distinct nodes');
  }
}

/**
 * Check the required Kubernetes Secrets against the selected installation settings before
 * starting the package.
 */
async function checkNamedSecrets(values: PackageValues, review: PackageReview, owner: PackageOwner,
  fleetTask: boolean)
{
  /** Keep the credential presence check on the installation whose settings were verified. */
  function readCredentialMarker(args: string[])
  {
    return ownedKubectl(owner, args);
  }

  await checkChatGptSecret(values.models?.chatGptLinkSecret, namespace, readCredentialMarker);
  const secrets: Record<string, SecretData> = {};
  for (const name of review.requiredSecrets) {
    const secret = values.secrets[name]!;
    const found = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret', secret,
      '--ignore-not-found', '-o', 'json']);
    if (!found)
      throw new Error(`Required secret is absent: ${name}`);
    const stored = packageRecord(found, packageSecret);
    if (name === runtimeSettings && !fleetTask && stored.data?.['OPENCRANE_FLEET_TASK'] !== undefined) {
      throw new Error('Package prepared by a fleet task requires a fleet installer');
    }
    checkReplicaSettings(name, stored, values);
    checkSecretFields(name, stored, values.exposure?.public?.enabled === true);
    checkModelSecrets(name, stored, values.models);
    secrets[name] = stored;
  }
  if (values.exposure?.public?.enabled === true) {
    const runtime = decodeSecret(secrets[runtimeSettings]!);
    const bootstrap = decodeSecret(secrets[bootstrapSecret]!);
    checkPublicSettings(values, runtime);
    checkPublicSettings(values, { ...runtime, ...bootstrap });
    const found = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret',
      'package-sign-in', '--ignore-not-found', '-o', 'json']);
    const signIn = found ? packageRecord(found, packageSecret) : undefined;
    if (!signIn?.data?.['credential']) {
      throw new Error('Public sign-in credential is absent');
    }
  }
  if (values.models?.qualification) {
    const found = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret',
      'model-qualification', '--ignore-not-found', '-o', 'json']);
    const stored = found ? packageRecord(found, packageSecret) : undefined;
    const encoded = stored?.data?.['credential'];
    const credentialBytes = encoded ? Buffer.from(encoded, secretEncoding) : undefined;
    const credential = credentialBytes?.toString('utf8');
    if (!credential || !/^[a-f0-9]{64}$/u.test(credential)) {
      throw new Error('Qualification credential is absent');
    }
  }
  return secrets;
}

/** Decode the checked settings in memory for comparison with the public sign-in policy. */
function decodeSecret(secret: SecretData)
{
  const settings: Record<string, string> = {};
  for (const [name, value] of Object.entries(secret.data ?? {})) {
    settings[name] = secretText(value);
  }
  return settings;
}

/** Reject unreviewed images and public endpoints before Helm applies the chart. */
async function checkRenderedPackage(valuesFile: string, review: PackageReview, fleetSetting: string)
{
  const location = valuesLocation(valuesFile);
  const args = ['template', release, chartDirectory, '--namespace', namespace,
    '--values', location.name, '--set', fleetSetting];
  const rendered = await command(helm, args, commandTimeoutMs, location.directory);
  const reviewedImages = new Set(Object.values(review.images));
  const renderedImages = rendered.matchAll(/^\s*"?(image|imageName)"?:\s*"?([^",\n]+)"?,?\s*$/gmu);
  let imageCount = 0;
  for (const image of renderedImages) {
    imageCount++;
    if (!reviewedImages.has(image[2]!) ||
        (image[1] === databaseImageField && image[2] !== review.images['postgres'])) {
      throw new Error('Rendered image is not reviewed');
    }
  }
  if (imageCount === 0)
    throw new Error('No pinned images rendered');
  if (/^kind: (Ingress|Gateway)\s*$/mu.test(rendered) ||
      /^\s*type: (LoadBalancer|NodePort)\s*$/mu.test(rendered) ||
      /^\s*host(Network|Port):\s*(true|[1-9][0-9]*)\s*$/mu.test(rendered) ||
      /tailscale\.com\/funnel/u.test(rendered)) {
    throw new Error('Rendered package exposes a public endpoint');
  }
}

/** Check the installed services and routes again before reporting readiness. */
async function checkLiveExposure(owner: PackageOwner)
{
  const gatewayResources = await ownedKubectl(owner, ['api-resources',
    '--api-group=gateway.networking.k8s.io', '--no-headers', '--output=name']);
  const resourcesToCheck = ['services', 'ingresses'];
  const available = gatewayResources.split('\n');
  if (available.includes(gatewayApi)) {
    resourcesToCheck.push(gatewayApi);
  }
  const live = await ownedKubectl(owner, ['-n', namespace, 'get',
    resourcesToCheck.join(','), '-o', 'json']);
  const resources = packageRecord(live, publicResources);
  for (const resource of resources.items) {
    if (resource.kind === ResourceKind.Ingress || resource.kind === ResourceKind.Gateway ||
        (resource.kind === ResourceKind.Service && resource.spec?.type !== privateService)) {
      throw new Error('Live package exposes a public endpoint');
    }
  }
}

/** Read the first Helm release Secret so upgrades cannot change the installer’s identity. */
async function releaseSecret(owner: PackageOwner)
{
  const secret = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret',
    `sh.helm.release.v1.${release}.v1`, '--ignore-not-found', '-o', 'json']);
  if (!secret)
    return undefined;
  return packageRecord(secret, helmSecret);
}

/** Match the saved installation label before trusting the first Helm release record. */
function requireOwnedRelease(secret: ReleaseSecret | undefined, owner: PackageOwner)
{
  if (!secret?.metadata.uid || !owner.installId ||
      secret.metadata.labels?.[installIdLabel] !== owner.installId) {
    throw new Error('Helm release ownership was not recorded');
  }
}

/** Require the same namespace and original Helm Secret before changing an installation. */
export async function checkedRelease()
{
  const owner = await verifyPackageOwner();
  const uid = await ownedReleaseSecretUid(owner);
  if (!uid || uid !== owner.releaseSecretUid) {
    throw new Error('Helm release belongs to another install');
  }
  return owner;
}

/** Run Helm only against the installation whose namespace and context still match. */
export async function releaseCommand(owner: PackageOwner, args: string[], timeoutMs?: number)
{
  await packageConnectionArgs(owner);
  return command(helm, [...args, '--kube-context', owner.context, '--namespace', owner.namespace],
    timeoutMs);
}

type PilotUpgradeValues = KeyCheckRelease & {
  chartVersion?: string;
  exposure?: { public?: { enabled?: boolean } };
  pilotRestore?: { enabled?: boolean };
  images?: Record<string, string>;
  secrets?: { scanner?: string; runtime?: string; runtimeFiles?: string };
  runtimeSettings?: ReturnType<typeof installedSettings.parse>['runtimeSettings'];
  scanner?: { approvedSha: string };
  models?: PackageModels;
};

/** Use the exact settings of a saved Helm revision when checking a possible rollback. */
export async function installedValues(
  owner: PackageOwner, revision?: string,
): Promise<PilotUpgradeValues>
{
  const args = ['get', 'values', owner.release, '-o', 'json'];
  if (revision)
    args.push('--revision', revision);
  const current = await releaseCommand(owner, args);
  return packageRecord(current, installedSettings);
}

/** Check the installed pilot, its pinned bootstrap image and both key check identities. */
async function pilotUpgradeValues(owner: PackageOwner)
{
  const values = await installedValues(owner);
  const reviewFile = resolve(root, 'infra/package/reviewed-images.json');
  const review = packageRecord(await readBoundedText(reviewFile), packageReview);
  if (values.chartVersion !== review.chartVersion ||
      !values.exposure?.public?.enabled || values.pilotRestore?.enabled) {
    throw new Error('Application updates need an installed pilot with the same chart version');
  }
  const original = await releaseCommand(owner, ['get', 'values', owner.release, '--revision', '1',
    '-o', 'json']);
  const first = packageRecord(original, installedSettings);
  const bootstrapImage = first.images?.['server'];
  if (!bootstrapImage || !/@sha256:[a-f0-9]{64}$/u.test(bootstrapImage)) {
    throw new Error('The original bootstrap image is not pinned');
  }
  const scannerSecret = values.secrets?.scanner;
  if (!scannerSecret || !/^[a-z0-9][a-z0-9.-]*$/u.test(scannerSecret)) {
    throw new Error('The pilot scanner Secret is missing');
  }
  await checkInheritedKeySettings(owner, values);
  await verifyReleaseKeys(owner, values, true);
  return { bootstrapImage, scannerSecret, serverImage: values.images?.['server'], values };
}

/** Choose a single rollback revision and refuse an unfinished Helm change. */
async function deployedRevision(owner: PackageOwner)
{
  const output = await releaseCommand(owner, ['history', owner.release, '-o', 'json']);
  const history = packageRecord(output, helmHistory);
  /** Identify the revision currently serving the pilot. */
  function deployed(entry: RevisionState)
  {
    return entry.status === servingRevision;
  }
  /** Detect a Helm operation that could make the rollback choice ambiguous. */
  function pending(entry: RevisionState)
  {
    return entry.status.startsWith(pendingPrefix);
  }
  const revisions = history.filter(deployed);
  const revision = revisions[0]?.revision;
  if (revisions.length !== 1 || !revision || !Number.isSafeInteger(revision) ||
      revision < 1 || history.some(pending)) {
    throw new Error('Helm needs one deployed revision and no change already in progress');
  }
  return String(revision);
}

/** Save the host checks with the installation before the approved application starts. */
async function recordHostPreflight(owner: PackageOwner, image: string)
{
  /** Check hosts through the verified target without switching Kubernetes contexts. */
  function checkOnTarget(args: string[])
  {
    return ownedKubectl(owner, args);
  }
  const options: HostCheckOptions = { command: checkOnTarget, namespace, image, localCommand: command };
  const override = process.env['OPENCRANE_ACCEPT_DEV_HOST_RISK'];
  if (override !== undefined)
    options.override = override;
  owner.hostPreflight = await checkPackageHosts(options);
  await saveOwner(owner);
}

/** Keep the scanner credentials when the approved release changes its signatures. */
async function prepareUpgradeScanner(owner: PackageOwner, previousName: string, approvals: string)
{
  const { publishApprovedScanner } = await import('../package/publish-approved-images.mjs');
  const approval = await publishApprovedScanner(approvals);
  const name = `package-scanner-${approval.approvedSha}`;
  const previousText = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret', previousName,
    '-o', 'json']);
  const previous = packageRecord(previousText, packageSecret);
  checkSecretFields('scanner', previous);
  const data = { ...previous.data };
  for (const file of ['signatures.json', 'release.json']) {
    const contents = await readBoundedText(resolve(approval.destination, file));
    const bytes = Buffer.from(contents);
    data[file] = bytes.toString(secretEncoding);
  }
  const secret = immutableSecret(name, data);
  const foundText = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret', name,
    '--ignore-not-found', '-o', 'json']);
  if (foundText) {
    const found = packageRecord(foundText, packageSecret);
    if (!found.immutable || !isDeepStrictEqual(found.data, data)) {
      throw new Error('The new scanner Secret already exists with different settings');
    }
  } else {
    await createImmutableSecret(owner, secret);
  }
  return { ...approval, name };
}

/** Check the recorded settings and both current Secrets before reusing a Helm revision. */
export async function checkInheritedKeySettings(owner: PackageOwner, values: PilotUpgradeValues)
{
  const { secrets, runtimeSettings: shared } = values;
  if (shared)
    rejectSharedKeyChecks(Object.keys(shared));
  for (const name of [secrets?.runtime, secrets?.runtimeFiles])
  {
    if (!name || !/^[a-z0-9][a-z0-9.-]*$/u.test(name))
      throw new Error('The pilot runtime Secret is missing');
    const text = await ownedKubectl(owner, ['-n', namespace, 'get', 'secret', name, '-o', 'json']);
    const secret = packageRecord(text, packageSecret);
    if (!secret.data)
      throw new Error('The pilot runtime Secret is missing');
    rejectSharedKeyChecks(Object.keys(secret.data));
  }
}

/** Read only from the namespace bound to this checked release. */
function readKeyCheckSecret(owner: PackageOwner)
{
  /** Distinguish an absent role from a failed Kubernetes read. */
  function read(name: string)
  {
    const args = ['-n', namespace, 'get', 'secret', name, '--ignore-not-found', '-o', 'json'];
    return ownedKubectl(owner, args);
  }

  return read;
}

/** Refuse expired or substituted credentials before selecting a Helm revision. */
export async function verifyReleaseKeys(owner: PackageOwner, release: KeyCheckRelease,
  keepRollbackHour: boolean)
{
  const { readPinnedKeyChecks, requireRollbackWindow, personalApprovalSecrets } =
    await import('../package/key-check-secrets.ts');
  const read = readKeyCheckSecret(owner);
  const approval = personalApprovalSecrets(owner.namespace, owner.namespaceUid);
  const submission = await readPinnedKeyChecks(read, release);
  const review = await approval.readPinned(read, release);
  if (review && !submission)
    throw new Error('Approval requires the matching release to include key check credentials');
  if (submission && keepRollbackHour)
    requireRollbackWindow(submission.expiresAt);
  if (review && keepRollbackHour)
    requireRollbackWindow(review.expiresAt);
}

/**
 * Prepare only the website roles for this slot. The offline checks call this directly.
 * The installer does not invoke it during setup, upgrade or restore.
 */
export async function prepareWebsitePermissionSecrets()
{
  const { privateDirectoryCheck } = await import('./private-directories.ts');
  const verifyDirectory = await privateDirectoryCheck(directory);
  const owner = await verifyPackageOwner();
  const { websitePermissionSecrets } = await import('../package/key-check-secrets-websites.ts');
  const roles = websitePermissionSecrets(owner.namespace, owner.namespaceUid);
  const readSecret = readKeyCheckSecret(owner);

  /** Refuse a changed slot before staging files or removing the installer's temporary copy. */
  async function read(name: string)
  {
    const record = await readSecret(name);
    await verifyDirectory();
    return record;
  }

  /** Recheck the staging directory before the installer submits each role to the original target. */
  async function create(secret: ImmutablePackageSecret)
  {
    await verifyDirectory();
    await createImmutableSecret(owner, secret);
  }

  return roles.install(directory, read, create);
}

/** Prepare new credentials only on installation or an explicitly approved application upgrade. */
async function prepareKeyCheck(owner: PackageOwner, installed?: KeyCheckRelease)
{
  const { ensureKeyCheckSecrets, upgradeKeyCheckSecrets, personalApprovalSecrets } =
    await import('../package/key-check-secrets.ts');
  const read = readKeyCheckSecret(owner);
  const approval = personalApprovalSecrets(owner.namespace, owner.namespaceUid);

  /** Create with the same namespace and context checks used for scanner updates. */
  function create(secret: ImmutablePackageSecret)
  {
    return createImmutableSecret(owner, secret);
  }
  if (installed)
  {
    const submission = await upgradeKeyCheckSecrets(directory, read, create, installed);
    const review = await approval.upgrade(directory, read, create, installed);
    return { ...submission, ...review };
  }
  const submission = await ensureKeyCheckSecrets(directory, read, create);
  const review = await approval.install(directory, read, create);
  return { ...submission, ...review };
}

/** Create a Secret without exposing its value or host directory on the command line. */
async function createImmutableSecret(owner: PackageOwner, secret: ImmutablePackageSecret)
{
  const temporary = await mkdtemp(`${directory}/package-secret-`);
  try {
    await writeFile(resolve(temporary, 'secret.json'), JSON.stringify(secret), { mode: 0o600 });
    await packageConnectionArgs(owner);
    const connection = await connectionArgs(owner.context);
    await command('kubectl', [...connection, '-n', namespace, 'create', '-f', 'secret.json'],
      30_000, temporary);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

/** Check the installed release and approvals before upgrading the pilot in place. */
export async function upgradePackage()
{
  requirePilotOperator();
  const { publishApprovedApplication } = await import('../package/publish-approved-images.mjs');
  const owner = await checkedRelease();
  const { bootstrapImage, scannerSecret, serverImage, values } = await pilotUpgradeValues(owner);
  const conditions = await bootstrapConditions(owner);
  if (!conditions.some(completed)) {
    throw new Error('The original setup Job must be complete');
  }
  const revision = await command('git', ['rev-parse', 'HEAD']);
  const { requireUpdateSource } = await import('./pilot-update.ts');
  await requireUpdateSource(revision);
  const previous = await deployedRevision(owner);
  const { checkRollbackScanner } = await import('./pilot-update-scanner.ts');
  // Refuse an unusable rollback before publishing images or changing the installation.
  await checkRollbackScanner(owner, previous);
  const approvals = resolve(directory, 'release-approvals', revision);
  const approval = await publishApprovedApplication(approvals);
  if (approval.image === serverImage) {
    throw new Error('This application image is already installed');
  }
  await recordHostPreflight(owner, approval.image);
  await checkLiveExposure(owner);
  const scanner = await prepareUpgradeScanner(owner, scannerSecret, approvals);
  const keys = await prepareKeyCheck(owner, values);
  await applyPilotUpdate(owner, previous, [`images.server=${approval.image}`,
    `images.web=${approval.image}`, `images.scanner=${scanner.image}`,
    `scanner.approvedSha=${scanner.approvedSha}`, `secrets.scanner=${scanner.name}`,
    `bootstrapImage=${bootstrapImage}`], revision, keys);
  console.log(`PASS applied application approval from GitHub run ${approval.runId}`);
}

/** Pass only public fingerprints and their matching version suffixes to Helm. */
function privateRoleSettings(keys: KeyCheckRelease)
{
  const settings: string[] = [];
  if (keys.keyCheckFingerprint)
    settings.push(`keyCheckFingerprint=${keys.keyCheckFingerprint}`);
  if (keys.keyCheckRevision)
    settings.push(`keyCheckRevision=${keys.keyCheckRevision}`);
  if (keys.personalApprovalFingerprint)
    settings.push(`personalApprovalFingerprint=${keys.personalApprovalFingerprint}`);
  if (keys.personalApprovalRevision)
    settings.push(`personalApprovalRevision=${keys.personalApprovalRevision}`);
  return settings;
}

/** Keep each pair unchanged across the two Helm steps and leave the previous pair for rollback. */
async function applyPilotUpdate(owner: PackageOwner, previous: string, settings: string[],
  sourceRevision: string, keys?: KeyCheckRelease)
{
  const { updatePilot } = await import('./pilot-update.ts');
  if (keys)
    settings.push(...privateRoleSettings(keys));
  await updatePilot(owner, previous, settings, sourceRevision, keys);
}

/** Restrict manual rollback to a recorded revision of this installation. */
export async function rollbackPackage(revision: string)
{
  requirePilotOperator();
  if (!/^[1-9][0-9]*$/u.test(revision)) {
    throw new Error('Select a recorded Helm revision');
  }
  const owner = await checkedRelease();
  const { rollbackPilot } = await import('./pilot-update.ts');
  await rollbackPilot(owner, revision);
}

/** Confirm the selected workloads have started and no public endpoint has appeared. */
export async function waitForPilot(owner: PackageOwner)
{
  // Leave the recovery claim unbound until a recovery installation uses it.
  const values = await installedValues(owner);
  const deployments = ['backup-catalogue'];
  if (values.models?.qualification)
    deployments.push('model-qualification');
  await waitForPackageDeployments(owner, values.models?.mode === PackageMode.Provider, deployments);
  await checkLiveExposure(owner);
}

/** Record the release UID only if Helm created the Secret for this installation. */
async function ownedReleaseSecretUid(owner: PackageOwner)
{
  const secret = await releaseSecret(owner);
  if (!secret)
    return undefined;
  requireOwnedRelease(secret, owner);
  return secret.metadata.uid;
}

/** Recognise a successful bootstrap before allowing application updates. */
function completed(condition: JobCondition)
{
  return condition.type === completeCondition && condition.status === trueCondition;
}

/** Recognise a failed bootstrap so installation can stop without waiting for the timeout. */
function failed(condition: JobCondition)
{
  return condition.type === failedCondition && condition.status === trueCondition;
}

/** Read the current setup Job conditions while allowing an initial wait for status. */
async function bootstrapConditions(owner: PackageOwner)
{
  const output = await ownedKubectl(owner, ['-n', namespace, 'get', 'job', 'bootstrap', '-o', 'json']);
  const job = packageRecord(output, bootstrapJob);
  return job.status?.conditions ?? [];
}

/** Stop installation on setup failure or when the bootstrap deadline expires. */
async function waitForBootstrap(owner: PackageOwner)
{
  const deadline = Date.now() + bootstrapDeadlineMs;
  while (Date.now() < deadline) {
    const conditions = await bootstrapConditions(owner);
    if (conditions.some(completed))
      return;
    if (conditions.some(failed)) {
      throw new Error('Package bootstrap Job failed');
    }
    await delay(bootstrapPollMs);
  }
  throw new Error('Package bootstrap Job timed out');
}

/** Give Computers the current private gateway address after install, upgrade or rollback. */
export async function configureComputerGateway(owner: PackageOwner)
{
  const output = await ownedKubectl(owner, ['-n', namespace, 'get', 'service', 'server', '-o', 'json']);
  const service = packageRecord(output, gatewayService);
  const address = service.spec?.clusterIP;
  if (service.spec?.type !== privateService || !address || isIP(address) === 0) {
    throw new Error('The private gateway Service has no ClusterIP');
  }
  const patch = JSON.stringify({ data: { gateway: `http://${address}:43000` } });
  await ownedKubectl(owner, ['-n', namespace, 'patch', 'configmap', 'computer-runtime',
    '--type=merge', '-p', patch]);
}

/** Validate the target and reviewed settings before installing the package on its owner. */
export async function installPackage(valuesFile: string)
{
  const owner = await verifyPackageOwner();
  /** Apply the same ownership and time checks to dependency probes during installation. */
  function checkedKubectl(args: string[], timeoutMs?: number, signal?: AbortSignal,
    deadline?: number)
  {
    return ownedKubectl(owner, args, timeoutMs, signal, deadline);
  }
  const { values, review } = await readReviewedValues(valuesFile);
  const fleetTask = process.env['OPENCRANE_FLEET_TASK'] !== undefined;
  requireFleetStandInProvider(values.models?.mode === PackageMode.Provider && !values.models.qualification);
  // Give the models container the same restriction even if preparation had no marker.
  const fleetSetting = `models.fleetTask=${fleetTask}`;
  await recordHostPreflight(owner, values.images['server']!);
  await checkCnpgInstallation(values, namespace, checkedKubectl);
  const secrets = await checkNamedSecrets(values, review, owner, fleetTask);
  if (values.natsCluster?.enabled) {
    await checkClusterNodes(owner);
    const { checkPreparedNatsRoutes } = await import('../package/prepare-nats-routes.ts');
    await checkPreparedNatsRoutes(valuesFile, owner);
  }
  await checkNatsInputs(secrets);
  await checkRenderedPackage(valuesFile, review, fleetSetting);
  if (await releaseSecret(owner))
    throw new Error('A Helm release already uses this namespace');
  const nodeArgs = ['get', 'nodes', '-o', 'json'];
  const planned = computerPullNodes(await checkedKubectl(nodeArgs));
  const pullArguments = computerPullArguments(planned);
  const timeout = computerPullProcessTimeout(planned);
  const keySettings: string[] = [];
  if (!values.pilotRestore?.enabled)
  {
    const keys = await prepareKeyCheck(owner);
    for (const setting of privateRoleSettings(keys))
      keySettings.push('--set-string', setting);
  }
  // Save the identity before Helm runs so interrupted cleanup can recognise this install.
  owner.installId = randomUUID();
  await saveOwner(owner);
  try {
    const location = valuesLocation(valuesFile);
    await packageConnectionArgs(owner);
    await command(helm, ['install', release, chartDirectory,
      '--kube-context', owner.context, '--namespace', namespace, '--values', location.name,
      '--labels', `${installIdLabel}=${owner.installId}`,
      '--wait=false', '--set', fleetSetting, ...keySettings, ...pullArguments], timeout, location.directory);
  } catch (error) {
    const releaseUid = await ownedReleaseSecretUid(owner);
    if (releaseUid)
      owner.releaseSecretUid = releaseUid;
    else
      delete owner.releaseSecretUid;
    await saveOwner(owner);
    throw error;
  }
  const releaseUid = await ownedReleaseSecretUid(owner);
  if (releaseUid)
    owner.releaseSecretUid = releaseUid;
  else
    delete owner.releaseSecretUid;
  if (!owner.releaseSecretUid)
    throw new Error('Helm did not record its release');
  await saveOwner(owner);
  await configureComputerGateway(owner);
  if (!values.pilotRestore?.enabled)
    await waitForBootstrap(owner);
  const storage = ['objects'];
  if (values.pilotRestore?.enabled)
    storage.push('nats', 'postgres');
  for (const service of storage) {
    await checkedKubectl(['-n', namespace, 'rollout', 'status', `statefulset/${service}`,
      '--timeout=120s'], storageTimeoutMs);
  }
  await waitForPackageDeployments(owner, values.models?.mode === PackageMode.Provider);
  await checkLiveExposure(owner);
  // Refuse readiness if a computer could now land on a node that missed the pull.
  const latest = computerPullNodes(await checkedKubectl(nodeArgs));
  checkComputerPullCoverage(planned, latest);
  if (!values.pilotRestore?.enabled) {
    const { warmUpPackage } = await import('./package-warm-up.ts');
    await warmUpPackage(owner, planned);
  }
}

/** Wait for the workers required by this installation’s model and backup settings. */
async function waitForPackageDeployments(owner: PackageOwner, providerMode: boolean,
  extra: string[] = [])
{
  const deployments = [
    'scanner', 'server', 'web', 'worker-members', 'worker-mcp-catalogue', 'worker-computers',
    'worker-conversations', 'worker-files', 'worker-budgets', 'worker-audit',
    'worker-dispatcher', ...(providerMode ? ['worker-routines'] : []), ...extra,
  ];
  for (const deployment of deployments) {
    await ownedKubectl(owner, ['-n', namespace, 'rollout', 'status', `deployment/${deployment}`,
      '--timeout=180s'], deploymentTimeoutMs);
  }
}

/** Delete only the original release and namespace after checking for other installations. */
export async function removePackage(checkUnrecordedNamespace = true)
{
  const owner = await readOwner();
  if (!owner) {
    // Ordinary Compose teardown must not depend on an unrelated Kubernetes check.
    if (checkUnrecordedNamespace && await getNamespace()) {
      throw new Error('Unrecorded package namespace is busy');
    }
    return;
  }
  await requireOwner();
  const { context } = await targetConnection();
  if (owner.worktree !== root || owner.slot !== stackId || owner.context !== context ||
      owner.namespace !== namespace || owner.release !== release) {
    throw new Error('Package ownership differs from the recorded target');
  }
  if (!await getNamespace(context)) {
    await rm(recordFile, { force: true });
    return;
  }
  await verifyPackageOwner();
  const listed = await command(helm, ['list', '--all', '--kube-context', context,
    '--namespace', namespace, '--output', 'json']);
  const releases = packageRecord(listed, helmReleases);
  for (const installed of releases) {
    if (installed.name !== release)
      throw new Error('Another Helm release uses this namespace');
  }
  const secret = await releaseSecret(owner);
  if (releases.length > 0 || secret) {
    requireOwnedRelease(secret, owner);
    if (!owner.releaseSecretUid) {
      // Keep the recovered UID so a later retry checks the same release.
      owner.releaseSecretUid = secret!.metadata.uid;
      await saveOwner(owner);
    }
  }
  if (owner.releaseSecretUid) {
    if (secret?.metadata.uid !== owner.releaseSecretUid) {
      throw new Error('Helm release belongs to another install');
    }
  }
  // Let the computer controller release its Pod and volumes while its warm pool still exists.
  await kubectl(['-n', namespace, 'delete', 'sandboxclaims', '--all',
    '--ignore-not-found', '--wait=true', '--timeout=120s'], context, storageTimeoutMs);
  await command(helm, ['uninstall', release, '--kube-context', context,
    '--namespace', namespace, '--ignore-not-found']);
  await kubectl(['delete', 'namespace', namespace, '--wait=true'], context);
  await rm(recordFile, { force: true });
}
