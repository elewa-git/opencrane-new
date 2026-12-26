/** @file Check that a saved privacy result still belongs to the current silo and installation. */
import { execFileSync } from 'node:child_process';
import { hash } from '@opencrane/events-digest';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { checks, qualifications } from './qualification-checks.ts';

/** Require the caller to validate each probe reply with the supplied deployment schema. */
type Probe = <Reply>(
  containerId: string, args: string[], validator: z.ZodType<Reply>,
) => Promise<Reply>;

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
const containerSchema = z.object({
  Id: z.string().regex(/^[a-f0-9]{64}$/u), Image: digest, Created: z.iso.datetime(),
  RestartCount: z.literal(0), State: z.object({ Running: z.literal(true), StartedAt: z.iso.datetime() }),
  HostConfig: z.object({ ReadonlyRootfs: z.literal(true) }),
  Mounts: z.array(z.object({ Destination: z.string() })),
  Config: z.object({ Env: z.array(z.string()) }),
});
const imageSchema = z.object({
  Id: digest, Config: z.object({ Labels: z.record(z.string(), z.string()) }),
});
const bindingSchema = z.strictObject({
  sourceSha: z.string().regex(/^[a-f0-9]{40}$/u), imageDigest: digest,
  environmentId: z.string().regex(/^[a-f0-9]{64}$/u), siloId: digest,
  installationId: digest, runId: z.uuid(), freshInstall: z.literal(true),
});

const freshSchema = z.strictObject({
  created: z.iso.datetime(), lastSequence: z.number().int().nonnegative(),
  eventCount: z.number().int().nonnegative(),
});
const freshProbe = `
import { connectNats } from '/app/libs/event-store/main/src/nats-connection.ts';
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

const resultPath = '/etc/opencrane/private-memory-qualification-result.json';
const resultSchema = bindingSchema.extend({
  result: z.literal('PASS'),
  checks: z.record(z.enum(checks), z.literal('PASS')),
  qualifications: z.record(z.enum(qualifications), z.literal('PASS')),
  receiptDigests: z.array(digest).length(checks.length + qualifications.length),
});

/** Read only a short, protected result owned by the system administrator. */
function savedResult(): string {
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
export async function readDeploymentQualification(silo: string, probe: Probe)
{
  const target = deploymentTarget();
  if (target.siloId !== silo) throw new Error('wrong_silo');
  const saved = savedResult();
  const result = resultSchema.parse(JSON.parse(saved));
  if (new Set(result.receiptDigests).size !== checks.length + qualifications.length) {
    throw new Error('incomplete_qualification');
  }
  const before = measure(target.containerId);
  const state = await readEventState(target.containerId, probe);
  const installationId = hash(JSON.stringify([before.installationId, state.created]));
  const expected = { sourceSha: before.sourceSha, imageDigest: before.imageDigest,
    environmentId: before.environmentId, siloId: hash(silo), installationId };
  if (before.siloId !== expected.siloId) throw new Error('wrong_silo');
  assertSame(expected, result);
  await assertInstallation(target.containerId, before, state.created, probe);
  assertSame(target, deploymentTarget());
  /** Refuse a changed target or result before releasing private data. */
  function confirm() {
    assertSame(target, deploymentTarget());
    if (savedResult() !== saved) throw new Error('qualification_changed');
  }
  confirm();
  const runtime = { sourceSha: result.sourceSha, imageDigest: result.imageDigest,
    environmentId: result.environmentId };
  const qualification = { ...runtime, result: result.result, checks: result.checks };
  return { runId: result.runId, confirm, catalogue: { runtime, qualification } };
}

/** Read a bounded reply from the local Docker service. */
function docker(args: string[], input = ''): unknown {
  const command = ['--host', 'unix:///var/run/docker.sock', ...args];
  const options = {
    encoding: 'utf8' as const, input, timeout: 120_000, killSignal: 'SIGKILL' as const,
    maxBuffer: 65_536, stdio: 'pipe' as const,
  };
  // Keep Docker errors and child output in memory; callers receive only a fixed refusal.
  const output = execFileSync('/usr/bin/docker', command, options);
  return JSON.parse(output) as unknown;
}


/** Identify the running installation and reject changes to its code. */
export function measure(containerId: string) {
  const containers = docker(['inspect', '--type', 'container', containerId]);
  const container = z.array(containerSchema).length(1).parse(containers)[0]!;
  if (container.Id !== containerId) {
    throw new Error('container_changed');
  }
  for (const mount of container.Mounts) {
    // Refuse overrides of the image's code, interpreter and installed libraries.
    if (!mount.Destination.startsWith('/run/') && !mount.Destination.startsWith('/var/')) {
      throw new Error('mutable_code');
    }
  }
  const images = docker(['image', 'inspect', container.Image]);
  const image = z.array(imageSchema).length(1).parse(images)[0]!;
  if (image.Id !== container.Image) {
    throw new Error('image_changed');
  }
  const host = z.string().min(1).max(200).parse(docker(['info', '--format', '{{json .ID}}']));
  const silos = container.Config.Env.filter(isSiloSetting);
  if (silos.length !== 1) {
    throw new Error('silo_missing');
  }
  const silo = z.string().min(1).max(200).parse(silos[0]!.slice(8));
  const siloId = hash(silo);
  const environmentId = hash(JSON.stringify([host, siloId])).slice(7);
  const installationId = hash(JSON.stringify([container.Id, container.State.StartedAt]));
  const sourceSha = image.Config.Labels['org.opencontainers.image.revision'];
  return { sourceSha, imageDigest: image.Id, environmentId, siloId, installationId,
    created: container.Created };
}

/** Find the single silo setting that identifies this deployment. */
function isSiloSetting(value: string): boolean {
  return value.startsWith('SILO_ID=');
}

/** Reject any change in the fields used to identify the deployment. */
function assertSame(expected: object, actual: object): void {
  for (const [name, value] of Object.entries(expected)) {
    if (Reflect.get(actual, name) !== value) {
      throw new Error('deployment_changed');
    }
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
  probe: Probe,
): Promise<void>
{
  assertSame(before, measure(containerId));
  if ((await readEventState(containerId, probe)).created !== streamCreated) {
    throw new Error('event_store_replaced');
  }
}

/** Require the protected target selected by the system administrator. */
export function deploymentTarget() {
  const path = '/etc/opencrane/private-memory-qualification.json';
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.uid !== 0 || (stat.mode & 0o022) !== 0 || stat.size > 1024) {
      throw new Error('unsafe_target_configuration');
    }
    const content = readFileSync(descriptor, 'utf8');
    const targetSchema = z.strictObject({
      containerId: z.string().regex(/^[a-f0-9]{64}$/u),
      computerContainerId: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
      siloId: z.string().min(1).max(200),
    });
    return targetSchema.parse(JSON.parse(content));
  } finally {
    closeSync(descriptor);
  }
}

export { bindingSchema, assertSame, resultPath };
