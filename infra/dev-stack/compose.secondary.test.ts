import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { z } from 'zod';

const exec = promisify(execFile);
const filesystemRoot = '/';
const certificatesPath = '/etc/ssl/certs';
const bundle = `${certificatesPath}/ca-certificates.crt`;
const privateModels = 'models';
const commandPort = 25118;
const keyCheckPort = 25119;
const approverPort = 25108;
const settlementPort = 25115;
const settlementPortText = String(settlementPort);

const mountSchema = z.object({
  type: z.string(),
  source: z.string(),
  target: z.string(),
  read_only: z.optional(z.boolean()),
});
const publishedPort = z.object({
  host_ip: z.optional(z.string()),
  published: z.optional(z.string()),
  target: z.int(),
});
const serviceSchema = z.object({
  command: z.nullish(z.array(z.string())),
  volumes: z.optional(z.array(mountSchema)),
  ports: z.optional(z.array(publishedPort)),
});
const composeSchema = z.object({ services: z.record(z.string(), serviceSchema) });
type Mount = z.output<typeof mountSchema>;
type Compose = z.output<typeof composeSchema>;

async function prepareServiceEnvironment(home: string) {
  const files = {
    postgres: 'POSTGRES_PASSWORD=synthetic-postgres-password\n',
    nats: 'NATS_AUTH_TOKEN=synthetic-nats-token\n',
    openfga: 'OPENFGA_DATASTORE_ENGINE=memory\n',
    minio: 'MINIO_ROOT_USER=synthetic-user\nMINIO_ROOT_PASSWORD=synthetic-minio-password\n',
    models: 'SILO_ID=synthetic-silo\n',
  };
  for (const [service, contents] of Object.entries(files)) {
    await writeFile(`${home}/${service}.env`, contents);
  }
}

async function composeConfiguration(home: string, secondary: boolean): Promise<Compose> {
  await prepareServiceEnvironment(home);
  const environment = {
    PATH: process.env['PATH'],
    HOME: home,
    DEV_STACK_DIR: home,
    DEV_STACK_ROOT: process.cwd(),
    DEV_STACK_UID: '1000',
    DEV_STACK_GID: '1000',
    PG_PORT: '55433',
    NATS_PORT: '44222',
    FGA_PORT: '48080',
    MINIO_PORT: '49000',
    MINIO_CONSOLE_PORT: '49001',
    MODEL_GATEWAY_PORT: '43000',
    MODEL_DECISION_PORT: String(approverPort),
    GATEWAY_COMMAND_PORT: String(commandPort),
    GATEWAY_KEY_CHECK_PORT: String(keyCheckPort),
    GATEWAY_MAINTENANCE_PORT: '25117',
    BUDGET_SETTLEMENT_PORT: settlementPortText,
    MODEL_READINESS_PORT: '43002',
    MODEL_STUB_PORT: '43003',
  };
  const args = ['compose', '--env-file', '/dev/null', '-f', 'infra/dev-stack/compose.yaml'];
  if (secondary) {
    args.push('-f', 'infra/dev-stack/compose.secondary.yaml');
  }
  args.push('config', '--format', 'json');
  const options = { env: environment };
  const result = await exec('docker', args, options);
  return readCompose(result.stdout);
}

function readCompose(text: string): Compose
{
  return composeSchema.parse(JSON.parse(text));
}

function exposesCertificateStore(mount: Mount) {
  const source = mount.source;
  const target = mount.target;
  return source === filesystemRoot || certificatesPath.startsWith(`${source}/`) ||
    source === certificatesPath || source.startsWith(`${certificatesPath}/`) ||
    target === certificatesPath || target.startsWith(`${certificatesPath}/`);
}

async function limitsCertificateMount() {
  const home = await mkdtemp(`${tmpdir()}/secondary-compose-`);
  const cleanup = { recursive: true, force: true };
  try {
    for (const secondary of [false, true]) {
      const configuration = await composeConfiguration(home, secondary);
      for (const [name, service] of Object.entries(configuration.services)) {
        const mounts = service.volumes ?? [];
        const certificates = mounts.filter(exposesCertificateStore);
        if (secondary && name === privateModels) {
          assert.equal(certificates.length, 1);
          const mount = certificates[0]!;
          assert.equal(mount.type, 'bind');
          assert.equal(mount.source, bundle);
          assert.equal(mount.target, bundle);
          assert.equal(mount.read_only, true);
        } else {
          assert.deepEqual(certificates, [], `${name} must not mount the host certificate store`);
        }
      }
      if (secondary) {
        assert.ok(configuration.services[privateModels]);
      }
    }
  } finally {
    await rm(home, cleanup);
  }
}

test('only secondary models mounts the single host CA bundle read-only', limitsCertificateMount);

async function keepsPrivateKeysOffModels() {
  const home = await mkdtemp(`${tmpdir()}/private-compose-`);
  try {
    const configuration = await composeConfiguration(home, true);
    const mounts = configuration.services[privateModels]!.volumes ?? [];
    for (const suffix of ['personal-keys', 'memory-keys']) {
      const privatePath = `${home}/${suffix}`;
      for (const mount of mounts) {
        assert.notEqual(mount.source, privatePath);
        assert(!privatePath.startsWith(`${mount.source}/`), 'Never mount a private key ancestor');
      }
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
test('secondary models cannot mount personal or memory keys through a parent directory',
  keepsPrivateKeysOffModels);

async function limitsBudgetPort()
{
  const home = await mkdtemp(`${tmpdir()}/secondary-budget-`);
  const cleanup = { recursive: true, force: true };
  try {
    for (const secondary of [false, true]) {
      const configuration = await composeConfiguration(home, secondary);
      const published: string[] = [];
      for (const [service, definition] of Object.entries(configuration.services)) {
        for (const port of definition.ports ?? []) {
          if (port.target !== settlementPort && port.published !== settlementPortText)
            continue;

          assert.equal(port.host_ip, '127.0.0.1');
          assert.equal(port.published, settlementPortText);
          assert.equal(port.target, settlementPort);
          published.push(service);
        }
      }
      const expected = secondary ? ['nats'] : [];
      assert.deepEqual(published, expected);
    }
  } finally {
    await rm(home, cleanup);
  }
}

test('the secondary Budget port stays on host loopback in the shared NATS network',
  limitsBudgetPort);

function rejectsUncheckedPorts()
{
  const invalid = '{"services":{"nats":{"ports":[{"host_ip":"127.0.0.1","target":"25115"}]}}}';

  function readInvalid()
  {
    readCompose(invalid);
  }

  assert.throws(readInvalid, /target/u);
}

test('reject malformed Compose ports before checking listener isolation', rejectsUncheckedPorts);

/** Keep the Approver in the private process and publish only the command listener for Server. */
async function limitsCommandPort()
{
  const home = await mkdtemp(`${tmpdir()}/secondary-commands-`);
  const cleanup = { recursive: true, force: true };
  try {
    for (const secondary of [false, true]) {
      const configuration = await composeConfiguration(home, secondary);
      const published: string[] = [];
      for (const [service, definition] of Object.entries(configuration.services)) {
        for (const port of definition.ports ?? []) {
          assert.notEqual(port.target, approverPort);
          assert.notEqual(port.published, String(approverPort));
          if (port.target !== commandPort && port.published !== String(commandPort))
            continue;
          assert.equal(port.host_ip, '127.0.0.1');
          assert.equal(port.published, String(commandPort));
          assert.equal(port.target, commandPort);
          published.push(service);
        }
      }
      const expected = secondary ? ['nats'] : [];
      assert.deepEqual(published, expected);
      if (secondary) {
        const command = configuration.services[privateModels]?.command;
        assert.ok(command?.includes('--forward-gateway-commands'));
      }
    }
  } finally {
    await rm(home, cleanup);
  }
}

test('only secondary Compose publishes Gateway commands on host loopback', limitsCommandPort);

async function restrictsKeyCheck()
{
  const home = await mkdtemp(`${tmpdir()}/secondary-keys-`);
  const folder = `${home}/gateway-key-check`;
  const cleanup = { recursive: true, force: true };
  try {
    for (const secondary of [false, true]) {
      const configuration = await composeConfiguration(home, secondary);
      const published: string[] = [];
      const mounted: string[] = [];
      for (const [service, definition] of Object.entries(configuration.services)) {
        for (const port of definition.ports ?? []) {
          if (port.target !== keyCheckPort && port.published !== String(keyCheckPort))
            continue;
          assert.equal(port.host_ip, '127.0.0.1');
          assert.equal(port.published, String(keyCheckPort));
          assert.equal(port.target, keyCheckPort);
          published.push(service);
        }
        for (const volume of definition.volumes ?? []) {
          assert(!folder.startsWith(`${volume.source}/`));
          assert.notEqual(volume.source, folder);
          if (!volume.source.startsWith(`${folder}/`))
            continue;
          assert.equal(service, privateModels);
          assert.equal(volume.read_only, true);
          assert.equal(volume.target, volume.source);
          mounted.push(volume.source.slice(folder.length + 1));
        }
      }
      const services = secondary ? ['nats'] : [];
      const files = secondary ? ['ca.crt', 'gateway.crt', 'gateway.key'] : [];
      assert.deepEqual(published, services);
      assert.deepEqual(mounted.sort(), files);
    }
  } finally {
    await rm(home, cleanup);
  }
}

test('restrict the secondary key check relay and TLS files to their intended roles', restrictsKeyCheck);
