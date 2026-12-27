/** @file Check that a saved privacy result still belongs to the current silo and installation. */
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import { hash, sha256Hex } from '@opencrane/events-digest';

import { checks, qualifications } from './qualification-checks.ts';

/** Require the caller to validate each probe reply with the supplied deployment schema. */
type Probe = <Reply>(
  containerId: string, args: string[], validator: z.ZodType<Reply>,
) => Promise<Reply>;

/** Require the same validated inspections from the collector and from Server. */
interface DeploymentReader
{
  /** Read exactly the container selected for the installation. */
  container<Reply>(containerId: string, validator: z.ZodType<Reply>): Reply;
  /** Read the metadata for that container's running image. */
  image<Reply>(imageId: string, validator: z.ZodType<Reply>): Reply;
  /** Read only the identity of the local Docker host. */
  host<Reply>(validator: z.ZodType<Reply>): Reply;
  /** Inspect the event stream through the supervised command in the selected container. */
  probe: Probe;
}

const text = z.string();
const digest = text.regex(/^sha256:[a-f0-9]{64}$/u);
const identifier = text.regex(/^[a-f0-9]{64}$/u);
const revision = text.regex(/^[a-f0-9]{40}$/u);
const containerSchema = z.object({
  Id: identifier, Image: digest, Created: z.iso.datetime(),
  RestartCount: z.literal(0), State: z.object({ Running: z.literal(true), StartedAt: z.iso.datetime() }),
  HostConfig: z.object({ ReadonlyRootfs: z.literal(true) }),
  Mounts: z.array(z.object({ Destination: z.string() })),
  Config: z.object({ Env: z.array(z.string()) }),
});
const imageSchema = z.object({
  Id: digest, Config: z.object({ Labels: z.record(z.string(), z.string()) }),
});
/** Require exactly one match so a partial or ambiguous lookup cannot identify a deployment. */
const containerList = z.array(containerSchema);
const imageList = z.array(imageSchema);
const singleContainer = containerList.length(1);
const singleImage = imageList.length(1);
const nonemptyIdentity = text.min(1);
const identity = nonemptyIdentity.max(200);

/** Bind a successful run to one fresh silo, image, host and container installation. */
const bindingSchema = z.strictObject({
  sourceSha: revision, imageDigest: digest,
  environmentId: identifier, siloId: digest,
  installationId: digest, runId: z.uuid(), freshInstall: z.literal(true),
});

const measurement = z.number();
const integer = measurement.int();
const count = integer.nonnegative();
const freshSchema = z.strictObject({
  created: z.iso.datetime(), lastSequence: count,
  eventCount: count,
});
const freshProbe = `
import { connectNats } from '/app/libs/event-store/nats/connection/src/nats-connection.ts';
import { jetstreamManager } from '@nats-io/jetstream';
const connection = await connectNats();
try {
  const manager = await jetstreamManager(connection);
  const info = await manager.streams.info('EVENTS');
  const observation = {
    created: info.created, lastSequence: info.state.last_seq, eventCount: info.state.messages,
  };
  process.stdout.write(JSON.stringify(observation));
} finally {
  await connection.close();
}
`;

/** Keep the verified result at the administrator-owned path shared with the collector. */
const resultPath = '/etc/opencrane/private-memory-qualification-result.json';
const successfulCheck = 'PASS';
const passed = z.literal(successfulCheck);
const receiptList = z.array(digest);
const resultSchema = bindingSchema.extend({
  result: passed,
  checks: z.record(z.enum(checks), passed),
  qualifications: z.record(z.enum(qualifications), passed),
  receiptDigests: receiptList.length(checks.length + qualifications.length),
});

/** Read only a short, protected result owned by the system administrator. */
function savedResult(): string
{
  const descriptor = openSync(resultPath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 ||
        stat.size === 0 || stat.size > 8192) {
      throw new Error('unsafe_qualification');
    }
    return readFileSync(descriptor, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

// Read the collector's protected output and measure the deployment again on every use.
/** Match all saved checks to this silo and the installation currently running. */
export async function readDeploymentQualification(silo: string, reader: DeploymentReader)
{
  const target = deploymentTarget();
  if (target.siloId !== silo)
    throw new Error('wrong_silo');
  const saved = savedResult();
  const result = resultSchema.parse(JSON.parse(saved));
  if (new Set(result.receiptDigests).size !== checks.length + qualifications.length) {
    throw new Error('incomplete_qualification');
  }
  const before = measure(target.containerId, reader);
  const state = await readEventState(target.containerId, reader.probe);
  const installationId = hash(JSON.stringify([before.installationId, state.created]));
  const expected = { sourceSha: before.sourceSha, imageDigest: before.imageDigest,
    environmentId: before.environmentId, siloId: hash(silo), installationId };
  if (before.siloId !== expected.siloId)
    throw new Error('wrong_silo');
  assertSame(expected, result);
  await assertInstallation(target.containerId, before, state.created, reader);
  assertSame(target, deploymentTarget());
  /** Refuse a changed target or result before releasing private data. */
  function confirm()
  {
    assertSame(target, deploymentTarget());
    if (savedResult() !== saved)
      throw new Error('qualification_changed');
  }
  confirm();
  const runtime = { sourceSha: result.sourceSha, imageDigest: result.imageDigest,
    environmentId: result.environmentId };
  const qualification = { ...runtime, result: result.result, checks: result.checks };
  return { runId: result.runId, confirm, catalogue: { runtime, qualification } };
}

/** Identify the running installation and reject changes to its code. */
export function measure(containerId: string, reader: DeploymentReader)
{
  const containers = reader.container(containerId, singleContainer);
  const container = containers[0]!;
  if (container.Id !== containerId) {
    throw new Error('container_changed');
  }
  for (const mount of container.Mounts) {
    // Refuse overrides of the image's code, interpreter and installed libraries.
    if (!mount.Destination.startsWith('/run/') && !mount.Destination.startsWith('/var/')) {
      throw new Error('mutable_code');
    }
  }
  const images = reader.image(container.Image, singleImage);
  const image = images[0]!;
  if (image.Id !== container.Image) {
    throw new Error('image_changed');
  }
  const host = reader.host(identity);
  const silos = container.Config.Env.filter(isSiloSetting);
  if (silos.length !== 1) {
    throw new Error('silo_missing');
  }
  const silo = identity.parse(silos[0]!.slice(8));
  const siloId = hash(silo);
  const environmentId = sha256Hex(JSON.stringify([host, siloId]));
  const installationId = hash(JSON.stringify([container.Id, container.State.StartedAt]));
  const sourceSha = image.Config.Labels['org.opencontainers.image.revision'];
  return { sourceSha, imageDigest: image.Id, environmentId, siloId, installationId,
    created: container.Created };
}

/** Find the single silo setting that identifies this deployment. */
function isSiloSetting(value: string): boolean
{
  return value.startsWith('SILO_ID=');
}

type IdentityFields = Readonly<Record<string, string | boolean | undefined>>;

/** Compare only the supplied identity fields. A receipt can include extra checks and timings. */
function assertSame<Fields extends IdentityFields>(expected: Fields, actual: NoInfer<Fields>): void
{
  for (const name in expected)
  {
    if (Object.hasOwn(expected, name) && actual[name] !== expected[name])
      throw new Error('deployment_changed');
  }
}

/** Inspect the event stream in the container that owns the installation. */
async function readEventState(containerId: string, probe: Probe)
{
  const args = ['/usr/local/bin/node', '--experimental-strip-types',
    '--input-type=module', '--eval', freshProbe];
  return probe(containerId, args, freshSchema);
}

/** Require an unused stream created during this installation. */
export async function assertFresh(
  containerId: string, containerCreated: string, probe: Probe,
): Promise<string>
{
  const observation = await readEventState(containerId, probe);
  if (observation.lastSequence !== 0 || observation.eventCount !== 0) {
    throw new Error('installation_used');
  }
  const created = Date.parse(observation.created);
  const now = Date.now();
  // Require a newly created event stream, including no history hidden by a purge.
  const installationCreated = Date.parse(containerCreated);
  if (created < installationCreated || created > now || now - installationCreated > 300_000) {
    throw new Error('installation_not_fresh');
  }
  return observation.created;
}

/** Recheck the container identity and creation time of the event stream. */
export async function assertInstallation(
  containerId: string, before: ReturnType<typeof measure>, streamCreated: string,
  reader: DeploymentReader,
): Promise<void>
{
  assertSame(before, measure(containerId, reader));
  const state = await readEventState(containerId, reader.probe);
  if (state.created !== streamCreated) {
    throw new Error('event_store_replaced');
  }
}

/** Require the protected target selected by the system administrator. */
export function deploymentTarget()
{
  const path = '/etc/opencrane/private-memory-qualification.json';
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || stat.size > 1024) {
      throw new Error('unsafe_target_configuration');
    }
    const content = readFileSync(descriptor, 'utf8');
    const targetSchema = z.strictObject({
      containerId: identifier,
      computerContainerId: identifier.optional(),
      siloId: identity,
    });
    return targetSchema.parse(JSON.parse(content));
  } finally {
    closeSync(descriptor);
  }
}

export { bindingSchema, assertSame, resultPath };
