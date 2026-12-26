/** @file Check inventory and database evidence without relying on an external Grype database. */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, it } from 'vitest';
import { hostedImageCheckedSchema } from '@opencrane/events-tools-images';
import { inspectHostedVulnerabilities, scanPinnedHostedSbom }
  from '../src/hosted-vulnerabilities.ts';

// Use fixed wire examples so protocol changes break these checks.
const imageExample = 'image';
const packageExample = 'npm';
const lowSeverity = 'Low';
const cleanVerdictExample = 'pass';
const grypeDatabase = 'db';
const dbImport = 'import';
const checkDatabase = 'status';
const standardPlatform = 'linux/amd64';
const sampleReply = {
  Normal: 'normal',
  Lost: 'lost',
  Duplicate: 'duplicate',
  Error: 'error',
  Timeout: 'timeout',
  Overflow: 'overflow',
} as const;

const exampleDatabaseBuild = '2026-11-07T10:00:00.000Z';
const now = Date.parse('2026-11-07T12:00:00.000Z');
const execute = promisify(execFile);
function digest(bytes: Buffer)
{
  const hash = createHash('sha256');
  hash.update(bytes);
  return hash.digest('hex');
}

function clock()
{
  return now;
}

const database = Buffer.from('pinned database fixture');
const imageDigest = 'a'.repeat(64);
const layerDigest = `sha256:${'d'.repeat(64)}`;
function fetchGrype()
{
  execFileSync('sh', ['scripts/fetch-hosted-grype.sh']);
}
beforeAll(fetchGrype, 120_000);
const artifact = { id: 'pkg-one', name: 'demo', version: '1.0.0', type: packageExample,
  locations: [{ path: '/app/demo', layerID: layerDigest }] };
const imageMetadata = { manifestDigest: `sha256:${imageDigest}`, os: 'linux',
  architecture: 'amd64', layers: [{ digest: layerDigest }] };
const sbom = Buffer.from(JSON.stringify({ descriptor: { name: 'syft', version: '1.54.0' },
  artifacts: [artifact], source: { type: imageExample, metadata: imageMetadata } }));

function report(severity: string | string[] = lowSeverity)
{
  return { matches: [{ artifact, vulnerability: { id: 'CVE-TEST', severity } }],
    source: { type: imageExample, target: imageMetadata }, distro: {},
    descriptor: { name: 'grype', version: '0.121.0', db: {
      built: '2026-11-07T10:00:00.000Z', schemaVersion: '6.0.0' } } };
}

type Scan = Parameters<typeof scanPinnedHostedSbom>;
type Input = Scan[0];
type Settings = Scan[1];
type Run = NonNullable<Scan[2]>;
type RunOptions = Parameters<Run>[2];
type InputChange = Partial<Pick<Input, 'platform' | 'sbomDigest' | 'packageCount'>>;
type Reply = typeof sampleReply[keyof typeof sampleReply];
type Report = ReturnType<typeof report>;
type MissingArtifact = { vulnerability: { severity: string } };
type MalformedReport = { truncated: true } | Omit<Report, 'matches'> & { matches: MissingArtifact[] };
type EmptyFinding = Record<string, never>;
type ReportExtras = { ignoredMatches?: EmptyFinding[]; alertsByPackage?: EmptyFinding[] };
type Scenario = {
  valid?: boolean;
  built?: string;
  report?: Report & ReportExtras | MalformedReport;
  reply?: Reply;
};

async function fixture(
  change?: Scenario,
  inputChange?: InputChange,
  databasePin?: string,
  duringScan?: (input: Input, settings: Settings) => void,
)
{
  const directory = await mkdtemp(join(tmpdir(), 'hosted-vulnerability-test-'));
  const databasePath = join(directory, 'database.tar.gz');
  await writeFile(databasePath, database);
  const binaryPath = resolve('.tools/grype');
  const calls: string[] = [];
  const state = {
    status: {
      valid: change?.valid ?? true,
      schemaVersion: '6.0.0',
      built: change?.built ?? exampleDatabaseBuild,
    },
    report: change?.report ?? report(),
    calls,
    reply: change?.reply ?? sampleReply.Normal,
  };
  function run(_binary: string, args: string[], options: RunOptions)
  {
    state.calls.push(args.join(' '));
    if (args[0] === grypeDatabase && args[1] === dbImport) {
      return Promise.resolve({ stdout: '' });
    }
    if (args[0] === grypeDatabase && args[1] === checkDatabase) {
      return Promise.resolve({ stdout: JSON.stringify(state.status) });
    }
    if (state.reply === sampleReply.Error) {
      return Promise.reject(new Error('/private/report/bytes'));
    }
    if (state.reply === sampleReply.Timeout) {
      return Promise.reject(new Error('scan timed out'));
    }
    if (state.reply === sampleReply.Overflow) {
      const oversizedOutput = 'import sys; sys.stdout.write("x" * (17 * 1024 * 1024))';
      return execute('python3', ['-c', oversizedOutput], options);
    }
    if (state.reply === sampleReply.Lost) {
      return Promise.resolve({ stdout: '' });
    }
    duringScan?.(input, settings);
    const output = JSON.stringify(state.report);
    if (state.reply === sampleReply.Duplicate) {
      return Promise.resolve({ stdout: output + output });
    }
    return Promise.resolve({ stdout: output });
  }
  const settings = { binaryPath, databasePath,
    databaseDigest: databasePin ?? digest(database) };
  const input = { sbom: Buffer.from(sbom), sbomDigest: inputChange?.sbomDigest ?? digest(sbom), imageDigest,
    platform: inputChange?.platform ?? standardPlatform,
    packageCount: inputChange?.packageCount ?? 1 };
  try {
    const result = await scanPinnedHostedSbom(input, settings, run, clock);
    return { result, state };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

it('keeps oversized subprocess output unavailable without saving its text', async function oversizedReply()
{
  const checked = await fixture({ reply: sampleReply.Overflow });
  assert.deepEqual(checked.result, { verdict: 'unavailable',
    reasonCode: 'vulnerability_scan_unavailable' });
});

it('records a dated digest-bound low-severity result from a fresh actual database', async function acceptLowSeverity()
{
  const { result, state } = await fixture();
  const repeated = await fixture();
  assert.equal(result.verdict, 'pass');
  assert.equal(repeated.result.verdict, 'pass');
  if (result.verdict !== cleanVerdictExample) {
    throw new Error('Expected evidence from a successful scan');
  }
  assert.partialDeepStrictEqual(result.evidence, { imageDigest, platform: 'linux/amd64',
    sbomDigest: digest(sbom), databaseDigest: digest(database),
    databaseUpdatedAt: '2026-11-07T10:00:00.000Z', findingCount: 1 });
  assert.equal(result.evidence?.['expiresAt'], '2026-11-08T10:00:00.000Z');
  assert.deepEqual(repeated.result, result);
  const vulnerability = hostedImageCheckedSchema.shape.checks.shape.vulnerability;
  const receipt = vulnerability.safeParse(result.receipt);
  assert.equal(receipt.success, true);
  assert.equal(state.calls.length, 3);
  assert.match(state.calls[2]!, /sbom:/u);
});

for (const severity of ['High', 'Critical', 'Unknown', 'Unexpected']) {
  it(`refuses ${severity} severity`, async function refuseSeverity()
  {
    const { result } = await fixture({ report: report(severity) });
    assert.notEqual(result.verdict, 'pass');
  });
}

it('refuses missing, stale and falsely repackaged database facts', async function rejectBadDatabase()
{
  const missing = await fixture({ valid: false });
  const built = '2026-11-06T10:00:00.000Z';
  const oldDatabase = report();
  oldDatabase.descriptor.db.built = built;
  const stale = await fixture({ built, report: oldDatabase });
  const newDatabase = report();
  newDatabase.descriptor.db.built = '2026-11-07T11:00:00.000Z';
  const changed = await fixture({ report: newDatabase });
  assert.notEqual(missing.result.verdict, 'pass');
  assert.notEqual(stale.result.verdict, 'pass');
  assert.notEqual(changed.result.verdict, 'pass');
});

it('refuses ignored findings, partial coverage and truncated output', async function rejectMissingCoverage()
{
  const ignored = await fixture({ report: { ...report(), ignoredMatches: [{}] } });
  const alert = await fixture({ report: { ...report(), alertsByPackage: [{}] } });
  const matches = [{ vulnerability: { severity: 'Low' } }];
  const partial = await fixture({ report: { ...report(), matches } });
  const truncated = await fixture({ report: { truncated: true } });
  for (const item of [ignored, alert, partial, truncated]) {
    assert.notEqual(item.result.verdict, 'pass');
  }
});

it('refuses a duplicate or lost scan reply, tool error and timeout', async function rejectLostReply()
{
  for (const reply of ['duplicate', 'lost', 'error', 'timeout'] as const) {
    const checked = await fixture({ reply });
    assert.notEqual(checked.result.verdict, 'pass');
    assert.doesNotMatch(JSON.stringify(checked.result), /\/private/u);
  }
});

it('refuses changed platform, SBOM hash and package coverage', async function rejectWrongInventory()
{
  const platform = await fixture(undefined, { platform: 'linux/arm64' });
  const altered = await fixture(undefined, { sbomDigest: 'c'.repeat(64) });
  const partial = await fixture(undefined, { packageCount: 2 });
  assert.notEqual(platform.result.verdict, 'pass');
  assert.notEqual(altered.result.verdict, 'pass');
  assert.notEqual(partial.result.verdict, 'pass');
});

it('refuses a database archive with the wrong approved digest', async function rejectUnapprovedArchive()
{
  const checked = await fixture(undefined, undefined, 'b'.repeat(64));
  assert.notEqual(checked.result.verdict, 'pass');
  assert.equal(checked.state.calls.length, 0);
});

it('refuses evidence when the caller changes checked digests during the scan', async function rejectChangedDigests()
{
  function changeDigests(input: Input, settings: Settings)
  {
    input.imageDigest = 'b'.repeat(64);
    input.sbomDigest = 'c'.repeat(64);
    settings.databaseDigest = 'd'.repeat(64);
  }
  const checked = await fixture(undefined, undefined, undefined, changeDigests);
  assert.deepEqual(checked.result, { verdict: 'unavailable',
    reasonCode: 'vulnerability_scan_unavailable' });
});

it('refuses evidence when the caller changes checked bytes and file settings', async function rejectChangedFiles()
{
  function changeFiles(input: Input, settings: Settings)
  {
    input.sbom[0] = 0;
    settings.binaryPath = '/replacement/grype';
    settings.databasePath = '/replacement/database';
  }
  const checked = await fixture(undefined, undefined, undefined, changeFiles);
  assert.deepEqual(checked.result, { verdict: 'unavailable',
    reasonCode: 'vulnerability_scan_unavailable' });
});

it('refuses a report naming another image', async function rejectUnrelatedImage()
{
  const replacement = report();
  replacement.source = { type: imageExample, target: {
    ...imageMetadata, manifestDigest: `sha256:${'b'.repeat(64)}` } };
  const checked = await fixture({ report: replacement });
  assert.notEqual(checked.result.verdict, 'pass');
});

it('does not reach the scanner when publisher verification fails', async function rejectUnverifiedPublisher()
{
  function unexpectedRead()
  {
    return Promise.reject(new Error('Registry must not be read'));
  }
  const request = { repository: 'registry.example/tool', imageDigest,
    platform: 'linux/amd64' };
  const options = { run: execute, cosign: resolve('.tools/cosign'), syft: resolve('.tools/syft'),
    osiPath: resolve('.tools/osi.json'), reviewPath: '/missing/review',
    binaryPath: resolve('.tools/grype'), databasePath: '/missing/database',
    databaseDigest: digest(database) };
  const result = await inspectHostedVulnerabilities(request, {}, unexpectedRead, options,
    clock);
  assert.deepEqual(result, { verdict: 'fail', reasonCode: 'signature_refused' });
});

async function checkFindingIdentity()
{
  const absentId = report();
  absentId.matches[0]!.vulnerability.id = '';
  const unrelated = report();
  unrelated.matches[0]!.artifact = { ...artifact, id: 'unlisted' };
  for (const example of [absentId, unrelated]) {
    const checked = await fixture({ report: example });
    assert.deepEqual(checked.result, {
      verdict: 'unavailable',
      reasonCode: 'vulnerability_scan_unavailable',
    });
  }
}
it('withholds receipts for missing vulnerability ids or foreign packages', checkFindingIdentity);

async function checkBlockingFinding()
{
  const checked = await fixture({ report: report('High') });
  assert.equal(checked.result.verdict, 'fail');
  assert.equal(checked.result.reasonCode, 'vulnerability_refused');
  assert.equal(checked.result.receipt?.verdict, 'fail');
}
it('distinguishes a verified high severity finding from an unreadable report', checkBlockingFinding);

async function checkArraySeverity()
{
  const advisory = await fixture({ report: report(['Low']) });
  const malformed = await fixture({ report: report(['High']) });
  assert.equal(advisory.result.verdict, 'pass');
  assert.deepEqual(malformed.result, {
    verdict: 'unavailable',
    reasonCode: 'vulnerability_scan_unavailable',
  });
}
it('keeps the existing severity conversion for advisory findings only', checkArraySeverity);

async function checkFreshnessBoundary()
{
  const built = '2026-11-06T12:00:00.000Z';
  const expired = report();
  expired.descriptor.db.built = built;
  const checked = await fixture({ built, report: expired });
  assert.deepEqual(checked.result, {
    verdict: 'unavailable',
    reasonCode: 'vulnerability_scan_unavailable',
  });
}
it('withholds a receipt from a database exactly one day old', checkFreshnessBoundary);
