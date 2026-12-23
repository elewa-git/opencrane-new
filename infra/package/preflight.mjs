import { readFileSync } from 'node:fs';
import { collectHost, hostFailures } from './host-preflight.mjs';
import { readPublicSettings } from './public-settings.mjs';
import { fetchApplicationApproval } from './application-approval.mjs';
import { fetchScannerApproval } from '../clamav/approval.mjs';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function requireImage(name, value, reviewed) {
  const digest = /@sha256:[a-f0-9]{64}$/u;
  if (typeof value !== 'string' || !digest.test(value)) {
    throw new Error(`Missing immutable image pin: ${name}`);
  }
  if (value !== reviewed) {
    throw new Error(`Image is absent from the reviewed list: ${name}`);
  }
}

function requireSecret(name, value) {
  if (typeof value !== 'string' || !/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/u.test(value)) {
    throw new Error(`Missing Kubernetes secret name: ${name}`);
  }
}

function checkPostgres(values, review) {
  const postgres = values.postgres;
  if (postgres === undefined) {
    return;
  }
  if (!postgres || typeof postgres !== 'object' || Array.isArray(postgres)) {
    throw new Error('Unsupported PostgreSQL setting');
  }
  // Keep recovery blocked until images, helpers and real storage recovery are checked.
  if (Object.hasOwn(postgres, 'recovery')) {
    throw new Error('CNPG recovery installation is not enabled');
  }
  // Refuse before Helm: suspending base backups does not stop WAL archiving.
  if (Object.hasOwn(postgres, 'backup')) {
    throw new Error('CNPG backup installation is not enabled');
  }
  const allowedKeys = ['mode', 'operatorContract', 'superuserSecret', 'applicationSecret'];
  for (const key of Object.keys(postgres)) {
    if (!allowedKeys.includes(key)) {
      throw new Error('Unsupported PostgreSQL setting');
    }
  }
  if (!['standalone', 'cnpg'].includes(postgres.mode)) {
    throw new Error('Unsupported PostgreSQL mode');
  }
  if (postgres.mode === 'standalone') {
    return;
  }
  if (postgres.operatorContract !== '1.30') {
    throw new Error('Unsupported CNPG operator contract');
  }
  for (const name of ['superuserSecret', 'applicationSecret']) {
    requireSecret(name, postgres[name]);
    if (postgres[name] === values.secrets.postgres) {
      throw new Error('Separate CNPG credential references are required');
    }
  }
  if (postgres.superuserSecret === postgres.applicationSecret) {
    throw new Error('Separate CNPG credential references are required');
  }
  requireImage('postgres', values.images.postgres, review.images.postgres);
  // Bind compatibility to the same digest that passed the existing image review.
  if (review.cnpg?.operatorContract !== postgres.operatorContract ||
      review.cnpg?.image !== values.images.postgres) {
    throw new Error('CNPG image compatibility is not reviewed');
  }
}

function checkNatsCluster(values, review) {
  const cluster = values.natsCluster;
  if (cluster === undefined) return;
  if (!cluster || typeof cluster !== 'object' || Array.isArray(cluster) ||
      cluster.enabled !== true || cluster.renderOnly !== false) {
    throw new Error('Unsupported NATS cluster setting');
  }
  const allowed = ['enabled', 'renderOnly', 'routeCASecret', 'peerCertificateSecrets'];
  for (const key of Object.keys(cluster)) {
    if (!allowed.includes(key)) throw new Error('Unsupported NATS cluster setting');
  }
  if (!Array.isArray(cluster.peerCertificateSecrets) || cluster.peerCertificateSecrets.length !== 3) {
    throw new Error('NATS cluster needs three peer references');
  }
  const references = [cluster.routeCASecret, ...cluster.peerCertificateSecrets];
  for (const reference of references) {
    requireSecret('NATS route', reference);
    if (reference.length > 253 || Object.values(values.secrets).includes(reference)) {
      throw new Error('NATS route references must be separate from client settings');
    }
  }
  if (new Set(references).size !== 4) throw new Error('NATS route references must be distinct');
  requireImage('server', values.images.server, review.images.server);
  requireImage('web', values.images.web, review.images.web);
  if (review.natsCluster?.replicas !== 3 ||
      review.natsCluster.server !== values.images.server ||
      review.natsCluster.web !== values.images.web ||
      !/^[a-f0-9]{40}$/u.test(review.natsCluster.sourceRevision ?? '')) {
    throw new Error('NATS cluster image compatibility is not reviewed');
  }
}

async function checkScanner(values, review) {
  if (review.scanner === undefined && values.scanner === undefined &&
      review.images.scanner === undefined && values.images.scanner === undefined) return;
  const scanner = values.scanner;
  if (!scanner || typeof scanner !== 'object' || Array.isArray(scanner) ||
      Object.keys(scanner).length !== 1 ||
      !/^[a-f0-9]{64}$/u.test(scanner.approvedSha) ||
      typeof values.images.scanner !== 'string') {
    throw new Error('Scanner manifest is absent from the reviewed release');
  }
  const approved = await fetchScannerApproval();
  requireImage('scanner', values.images.scanner, approved.image);
  if (scanner.approvedSha !== approved.approvedSha) {
    throw new Error('Scanner manifest is absent from the reviewed release');
  }
}

function checkPilotRestore(values) {
  const restore = values.pilotRestore;
  if (restore === undefined) return;
  if (!restore || typeof restore !== 'object' || Array.isArray(restore) ||
      typeof restore.enabled !== 'boolean' || typeof restore.backupId !== 'string') {
    throw new Error('Unsupported pilot restore setting');
  }
  for (const key of Object.keys(restore)) {
    if (!['enabled', 'backupId'].includes(key)) throw new Error('Unsupported pilot restore setting');
  }
  if (restore.enabled && (values.postgres?.mode === 'cnpg' || values.natsCluster?.enabled ||
      !/^[a-zA-Z0-9_-]{1,128}$/u.test(restore.backupId))) {
    throw new Error('Pilot restore needs a backup id and standalone storage');
  }
}

/** Flag unsupported keys so a misspelt model setting cannot silently take its default. */
function unknownModelSetting(key) {
  return !['mode', 'qualification', 'chatGptLinkSecret'].includes(key);
}

/**
 * Require HTTPS sign-in and a dedicated Secret for a live ChatGPT connection. Refuse linking
 * during restore or qualification.
 */
function checkChatGptLink(values) {
  const { chatGptLinkSecret: name, mode, qualification } = values.models;
  if (name === undefined || name === '') return;
  requireSecret('ChatGPT link', name);
  if (values.exposure?.public?.enabled !== true) {
    throw new Error('ChatGPT linking requires HTTPS sign-in settings');
  }
  const cluster = values.natsCluster;
  const shared = ['package-sign-in', 'model-qualification', 'pilot-backup-key',
    values.exposure?.public?.tlsSecret, ...Object.values(values.secrets), values.postgres?.superuserSecret,
    values.postgres?.applicationSecret, cluster?.routeCASecret];
  if (name.length > 253 || mode !== 'provider' || qualification || values.pilotRestore?.enabled ||
      shared.includes(name) || cluster?.peerCertificateSecrets?.includes(name)) {
    throw new Error('ChatGPT linking requires a separate Secret in live provider mode');
  }
}

/** Reject incompatible provider and test settings before the package is installed. */
function checkModels(values) {
  const models = values.models;
  if (models === undefined) return;
  if (!models || typeof models !== 'object' || Array.isArray(models) ||
      !['stub', 'provider'].includes(models.mode) ||
      Object.keys(models).some(unknownModelSetting) ||
      (models.qualification !== undefined &&
        (models.mode !== 'provider' || typeof models.qualification !== 'boolean'))) {
    throw new Error('Unsupported models setting');
  }
  checkChatGptLink(values);
}

async function check(values, review) {
  const allowedKeys = ['chartVersion', 'images', 'secrets', 'exposure', 'postgres', 'natsCluster',
    'scanner', 'pilotRestore', 'models'];
  for (const key of Object.keys(values)) {
    if (!allowedKeys.includes(key)) throw new Error('Unsupported package setting');
  }
  if (!values.images || !review.images) throw new Error('Image pins are missing');
  for (const [name, image] of Object.entries(review.images)) {
    if (!['scanner', 'server', 'web'].includes(name)) {
      requireImage(name, values.images[name], image);
    }
  }
  for (const name of Object.keys(values.images)) {
    if (!(name in review.images)) throw new Error('Unreviewed image role');
  }
  if (!values.secrets) throw new Error('Secret references are missing');
  const requiredSecrets = review.requiredSecrets ?? ['runtime'];
  for (const name of requiredSecrets) {
    requireSecret(name, values.secrets[name]);
  }
  for (const name of Object.keys(values.secrets)) {
    if (!requiredSecrets.includes(name)) throw new Error('Unsupported secret setting');
  }
  for (const role of ['server', 'web']) {
    if (role in review.images) requireImage(role, values.images[role], values.images[role]);
  }
  checkPilotRestore(values);
  checkModels(values);
  checkPostgres(values, review);
  checkNatsCluster(values, review);
  await checkScanner(values, review);
  readPublicSettings(values);
  if (review.chartVersion && values.chartVersion !== review.chartVersion) {
    throw new Error('Chart version differs from the reviewed version');
  }
  const application = await fetchApplicationApproval();
  for (const role of ['server', 'web']) {
    if (role in review.images) requireImage(role, values.images[role], application.image);
  }
}

try {
  if (process.argv[2] === '--host') {
    const failures = hostFailures(collectHost());
    if (failures.length > 0) throw new Error(failures.join('\n'));
    console.log('PASS F1 and F2: host swap and crash dump settings');
  } else {
    const values = readJson(process.argv[2]);
    const review = readJson(process.argv[3]);
    await check(values, review);
  }
} catch (error) {
  if (error instanceof SyntaxError) console.error('Invalid package JSON');
  else console.error(error.message);
  process.exitCode = 1;
}
