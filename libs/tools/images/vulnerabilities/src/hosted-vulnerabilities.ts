/** @file Check the tool inventory against the pinned local vulnerability database. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

import { sha256Hex as hash } from '@opencrane/events/digest';
import {
  type HostedImagePlatform,
  hostedImagePlatformSchema,
} from '@opencrane/events-tools-registration/platform';
import { type hostedImageCheckedSchema, HostedImageVerdict } from '@opencrane/events-tools-images';
import { messageJsonSchema } from '@opencrane/protocol-json';
import type {
  PublisherRequest, PublisherTrust, RegistryRead,
} from '@opencrane/tools-images-verification/types';
import {
  blobPrefix, digest, maximumLayers, maximumScannerOutputBytes, scannerTimeoutMs, syftVersion,
} from '@opencrane/tools-images-contracts/settings';
import { inspectHostedLicences } from '@opencrane/tools-images-licences';

const execute = promisify(execFile);
const pinnedBinaryDigest = 'bd511334178bc3002eb9eb58880f89e01e35f7fed7cfbe671171127a8afa3596';
const databaseLifetimeMs = 86_400_000;
const scanDeadlineMs = 180_000;
const maximumArchiveBytes = 512 * 1024 * 1024;
const maximumPackages = 50_000;
const scanUnavailable = 'vulnerability_scan_unavailable';
const scanRefused = 'vulnerability_refused';
const refused = { verdict: HostedImageVerdict.Unavailable, reasonCode: scanUnavailable } as const;
const grypeName = 'grype';
const grypeVersion = '0.121.0';
const syftName = 'syft';
const imageSource = 'image';
const linux = 'linux';
const imageArchitecture = {
  /** Identify the 64-bit x86 packages reported by Syft. */
  Amd64: 'amd64',
  /** Identify the 64-bit Arm packages reported by Syft. */
  Arm64: 'arm64',
} as const;
const severity = {
  /** Keep informational findings in the report. */
  Negligible: 'Negligible',
  /** Allow a low severity finding. */
  Low: 'Low',
  /** Allow a medium severity finding. */
  Medium: 'Medium',
  /** Refuse the image for a high severity finding. */
  High: 'High',
  /** Refuse the image for a critical finding. */
  Critical: 'Critical',
} as const;

type ImageChecks = z.output<typeof hostedImageCheckedSchema>['checks'];
type VulnerabilityReceipt = ImageChecks['vulnerability'];

type Input = {
  sbom: Buffer;
  sbomDigest: string;
  imageDigest: string;
  platform: typeof HostedImagePlatform[keyof typeof HostedImagePlatform];
  packageCount: number;
};
type Settings = { binaryPath: string; databasePath: string; databaseDigest: string };
type ProcessOptions = {
  cwd: string;
  env: Record<string, string>;
  timeout: number;
  maxBuffer: number;
};
type Run = (binary: string, arguments_: string[], options: ProcessOptions) => Promise<{ stdout: string }>;
type InventoryCheck = NonNullable<Parameters<typeof inspectHostedLicences>[4]>;
type InventoryEvidence = Parameters<InventoryCheck>[1];
type PassingReceipt = Extract<VulnerabilityReceipt, { verdict: typeof HostedImageVerdict.Pass }>;
type DatedEvidence = Omit<PassingReceipt, 'verdict'>;
type CheckedInventory = Omit<Input, 'sbom'>;
type ScanEvidence = DatedEvidence & CheckedInventory & { findingCount: number };
type ScanOutcome = {
  verdict: VulnerabilityReceipt['verdict'];
  reasonCode?: string;
  evidence?: ScanEvidence;
  receipt?: VulnerabilityReceipt;
};

const text = z.string();
const requiredText = text.min(1);
const locations = z.array(z.object({ layerID: text }));
const artifactSchema = z.object({
  id: requiredText,
  name: requiredText,
  version: requiredText,
  type: requiredText,
  locations: locations.min(1),
});
const layers = z.array(z.object({ digest: text }));
const requiredLayers = layers.min(1);
const metadataSchema = z.object({
  manifestDigest: text,
  os: z.literal(linux),
  architecture: z.enum(imageArchitecture),
  layers: requiredLayers.max(maximumLayers),
});
const image = z.literal(imageSource);
const packages = z.array(artifactSchema);
const requiredPackages = packages.min(1);
const inventorySchema = z.object({
  descriptor: z.object({ name: z.literal(syftName), version: z.literal(syftVersion) }),
  source: z.object({ type: image, metadata: metadataSchema }),
  artifacts: requiredPackages.max(maximumPackages),
});
const databaseSchema = z.object({ built: text, schemaVersion: requiredText });
const importedDatabase = databaseSchema.extend({ valid: z.literal(true) });
const findingSchema = z.object({
  artifact: z.object({ id: text }),
  vulnerability: z.object({ id: requiredText, severity: messageJsonSchema }),
});
const extraFindings = z.array(messageJsonSchema);
const reportSchema = z.object({
  matches: z.array(findingSchema),
  ignoredMatches: extraFindings.optional(),
  alertsByPackage: extraFindings.optional(),
  source: z.object({ type: image, target: metadataSchema }),
  descriptor: z.object({
    name: z.literal(grypeName),
    version: z.literal(grypeVersion),
    db: databaseSchema,
  }),
});

/** Keep future or stale dates out of the vulnerability evidence. */
function validDate(value: string, now: number)
{
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/u.test(value)) {
    throw new Error();
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > now || now - time >= databaseLifetimeMs)
    throw new Error();
  return time;
}

/** Identify the expected packages and image layers in the inventory. */
function packagesIn(input: Input)
{
  const { sbom, packageCount, imageDigest, platform } = input;
  const inventory = inventorySchema.parse(JSON.parse(sbom.toString('utf8')));
  const { source, artifacts } = inventory;
  if (source.metadata.manifestDigest !== blobPrefix + imageDigest ||
      `${source.metadata.os}/${source.metadata.architecture}` !== platform)
    throw new Error();
  const layerDigests = new Set<string>();
  for (const layer of source.metadata.layers)
    layerDigests.add(layer.digest);
  if (artifacts.length !== packageCount)
    throw new Error();
  const identifiers = new Set<string>();
  for (const artifact of artifacts) {
    if (identifiers.has(artifact.id))
      throw new Error();
    for (const location of artifact.locations) {
      if (!layerDigests.has(location.layerID))
        throw new Error();
    }
    identifiers.add(artifact.id);
  }
  return { identifiers, sourceMetadata: source.metadata };
}

/** Check that the finding refers to a known package before using its severity. */
function findingSeverity(finding: z.output<typeof findingSchema>, identifiers: Set<string>)
{
  if (!identifiers.has(finding.artifact.id))
    throw new Error();
  let level = finding.vulnerability.severity;
  if (level === severity.High || level === severity.Critical)
    return true;

  // Earlier reports also allowed a single advisory label inside arrays.
  // Keep that conversion limited to non-blocking severity labels.
  while (Array.isArray(level) && level.length === 1)
    level = level[0]!;
  if (level !== severity.Negligible && level !== severity.Low && level !== severity.Medium)
    throw new Error();
  return false;
}

/** Match the scan to the inventory and check each finding for a blocking severity. */
function inspectReport(bytes: string, status: z.output<typeof databaseSchema>,
  sourceMetadata: z.output<typeof metadataSchema>, identifiers: Set<string>)
{
  const report = reportSchema.parse(JSON.parse(bytes));
  const target = report.source.target;
  if (report.descriptor.db.built !== status.built ||
      report.descriptor.db.schemaVersion !== status.schemaVersion ||
      target.manifestDigest !== sourceMetadata.manifestDigest ||
      target.os !== sourceMetadata.os ||
      target.architecture !== sourceMetadata.architecture ||
      target.layers.length !== sourceMetadata.layers.length ||
      report.ignoredMatches?.length ||
      report.alertsByPackage?.length)
    throw new Error();
  for (let index = 0; index < target.layers.length; index += 1) {
    if (target.layers[index]!.digest !== sourceMetadata.layers[index]!.digest) {
      throw new Error();
    }
  }
  let blocked = false;
  for (const value of report.matches) {
    if (findingSeverity(value, identifiers))
      blocked = true;
  }
  return { blocked, findingCount: report.matches.length };
}

/** Check the supplied inventory and scanner settings before staging any files. */
function validateInput(input: Input, settings: Settings)
{
  if (!digest.test(input.imageDigest) || !digest.test(input.sbomDigest) ||
      hash(input.sbom) !== input.sbomDigest || !digest.test(settings.databaseDigest) ||
      !hostedImagePlatformSchema.options.includes(input.platform) ||
      input.sbom.length > maximumScannerOutputBytes)
    throw new Error();
  return packagesIn(input);
}

/** Refuse a result if the caller changed the inventory or settings during the scan. */
function checkedValuesUnchanged(input: Input, settings: Settings,
  checkedInput: Input, checkedSettings: Settings)
{
  return input.imageDigest === checkedInput.imageDigest &&
    input.sbomDigest === checkedInput.sbomDigest &&
    input.platform === checkedInput.platform &&
    input.packageCount === checkedInput.packageCount &&
    Buffer.isBuffer(input.sbom) && input.sbom.equals(checkedInput.sbom) &&
    settings.binaryPath === checkedSettings.binaryPath &&
    settings.databasePath === checkedSettings.databasePath &&
    settings.databaseDigest === checkedSettings.databaseDigest;
}

/** Check the Grype release and database archive against their expected digests. */
async function loadPinnedAssets(settings: Settings)
{
  const binary = await readFile(settings.binaryPath);
  if (hash(binary) !== pinnedBinaryDigest)
    throw new Error();
  const archiveStats = await stat(settings.databasePath);
  if (!archiveStats.isFile() || archiveStats.size > maximumArchiveBytes)
    throw new Error();
  const archive = await readFile(settings.databasePath);
  if (hash(archive) !== settings.databaseDigest)
    throw new Error();
  return { binary, archive };
}

/** Write private copies of the verified scanner, database and package inventory. */
async function stage(directory: string, binary: Buffer, archive: Buffer, sbom: Buffer)
{
  const binaryPath = join(directory, 'grype');
  const archivePath = join(directory, 'database.tar.gz');
  const sbomPath = join(directory, 'sbom.json');
  const configPath = join(directory, 'grype.yaml');
  // Execute the checked copy so a later change to the supplied path cannot replace it.
  await writeFile(binaryPath, binary, { mode: 0o700 });
  await writeFile(archivePath, archive, { mode: 0o600 });
  await writeFile(sbomPath, sbom, { mode: 0o600 });
  await writeFile(configPath, '{}', { mode: 0o600 });
  return { binaryPath, archivePath, sbomPath, configPath };
}

/** Run Grype with the private database and auto-updates turned off. */
function scannerOptions(directory: string)
{
  const env = { HOME: directory, TMPDIR: directory, XDG_CONFIG_HOME: directory,
    PATH: '/usr/bin:/bin', GRYPE_DB_CACHE_DIR: join(directory, 'db'),
    GRYPE_DB_AUTO_UPDATE: 'false', GRYPE_CHECK_FOR_APP_UPDATE: 'false',
    GRYPE_DB_VALIDATE_AGE: 'true', GRYPE_DB_MAX_ALLOWED_BUILT_AGE: '24h' };
  return { cwd: directory, env, timeout: scannerTimeoutMs, maxBuffer: maximumScannerOutputBytes };
}

/** Check that the imported database is usable and recent enough. */
function databaseStatus(output: string, now: number)
{
  const status = importedDatabase.parse(JSON.parse(output));
  const databaseTime = validDate(status.built, now);
  return { status, databaseTime };
}

/** Report findings only for this exact image, inventory and database. */
export async function scanPinnedHostedSbom(input: Input, settings: Settings,
  run: Run = execute, clock: () => number = Date.now)
{
  let directory: string | undefined;
  let checkedInput: Input | undefined;
  let checkedSettings: Settings | undefined;
  let outcome: ScanOutcome;
  try {
    const startedAt = clock();
    // Keep the bytes and names that are checked separate from caller-owned objects.
    checkedInput = { ...input, sbom: Buffer.from(input.sbom) };
    checkedSettings = { ...settings };
    const { identifiers, sourceMetadata } = validateInput(checkedInput, checkedSettings);
    const assets = await loadPinnedAssets(checkedSettings);
    directory = await mkdtemp(join(tmpdir(), 'hosted-vulnerability-'));
    const paths = await stage(directory, assets.binary, assets.archive, checkedInput.sbom);
    const options = scannerOptions(directory);
    await run(paths.binaryPath,
      ['db', 'import', paths.archivePath, '--config', paths.configPath], options);
    const checked = await run(paths.binaryPath,
      ['db', 'status', '-o', 'json', '--config', paths.configPath], options);
    const checkedAt = clock();
    const { status, databaseTime } = databaseStatus(checked.stdout, checkedAt);
    if (checkedAt < startedAt)
      throw new Error();
    const scanned = await run(paths.binaryPath,
      [`sbom:${paths.sbomPath}`, '-o', 'json', '--config', paths.configPath], options);
    const finishedAt = clock();
    validDate(status.built, finishedAt);
    if (finishedAt < checkedAt || finishedAt - startedAt > scanDeadlineMs)
      throw new Error();
    const result = inspectReport(scanned.stdout, status, sourceMetadata, identifiers);
    const evidence = { imageDigest: checkedInput.imageDigest, platform: checkedInput.platform,
      sbomDigest: checkedInput.sbomDigest, databaseDigest: checkedSettings.databaseDigest,
      databaseUpdatedAt: new Date(databaseTime).toISOString(),
      engineVersion: grypeVersion, checkedAt: new Date(finishedAt).toISOString(),
      expiresAt: new Date(databaseTime + databaseLifetimeMs).toISOString(),
      reportDigest: hash(Buffer.from(scanned.stdout)), findingCount: result.findingCount,
      packageCount: checkedInput.packageCount };
    const receiptFields = { checkedAt: evidence.checkedAt, expiresAt: evidence.expiresAt,
      engineVersion: evidence.engineVersion, databaseDigest: evidence.databaseDigest,
      databaseUpdatedAt: evidence.databaseUpdatedAt, reportDigest: evidence.reportDigest };
    if (result.blocked) {
      const receipt: VulnerabilityReceipt = { ...receiptFields, verdict: HostedImageVerdict.Fail,
        reasonCodes: [scanRefused] };
      outcome = { verdict: HostedImageVerdict.Fail, reasonCode: scanRefused, evidence, receipt };
    } else {
      const receipt: VulnerabilityReceipt = { ...receiptFields, verdict: HostedImageVerdict.Pass };
      outcome = { verdict: HostedImageVerdict.Pass, evidence, receipt };
    }
  } catch {
    // Discard scanner output and paths at this boundary; they may contain private package data.
    outcome = refused;
  } finally {
    if (directory) {
      try {
        await rm(directory, { recursive: true, force: true });
      } catch {
        outcome = refused;
      }
    }
  }
  if (checkedInput && checkedSettings &&
      !checkedValuesUnchanged(input, settings, checkedInput, checkedSettings)) {
    return refused;
  }
  return outcome;
}

type InspectOptions = Parameters<typeof inspectHostedLicences>[3] & Settings;

/** Start a vulnerability scan only after the licence checks succeed. */
export async function inspectHostedVulnerabilities(request: PublisherRequest, trust: Partial<PublisherTrust>,
  read: RegistryRead, options: InspectOptions, clock: () => number = Date.now)
{
  /** Scan the inventory that the licence checker produced for this platform. */
  async function checkSbom(sbom: Buffer, evidence: InventoryEvidence)
  {
    const platform = hostedImagePlatformSchema.safeParse(evidence.platform);
    if (!platform.success)
      return refused;
    const input: Input = { sbom, sbomDigest: evidence.sbomDigest,
      imageDigest: evidence.imageDigest, platform: platform.data,
      packageCount: evidence.packageCount };
    return scanPinnedHostedSbom(input, options, execute, clock);
  }
  try {
    return await inspectHostedLicences(request, trust, read, options, checkSbom);
  } catch {
    return refused;
  }
}
