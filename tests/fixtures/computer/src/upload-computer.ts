/** @file Run a disposable Computer and its model stub for bridge, upload and Memory tests. */

import { spawn, type SpawnOptionsWithStdioTuple } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { until } from '@opencrane/authz/testing';
import { tcpProxy } from '@opencrane/event-store/testing';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { approvalJourneyTool } from '../../../../infra/dev-stack/journey-tool-policy.ts';
import { computerCommands, computerLauncher, docker } from './computer-container.ts';
import { computerIssuer, installCredential } from './computer-credentials.ts';
import type { InstallationCredential, UploadComputerOptions } from './upload-computer.types.ts';

const defaultNodeOptions = '';
const loopback = '127.0.0.1';
const healthTimeoutMs = 30_000;
const held = '1';
const released = '0';
const stubAddress = /Stub ready (\d+)/u;
const gatewayAddress = '{{(index .IPAM.Config 0).Gateway}}';

/** Start the local provider and retain the address that it announces after binding. */
function modelStub(capture: string, fixture: UploadComputerOptions)
{
  const requestsPath = `${capture}/requests.jsonl`;
  const env = {
    ...process.env,
    STUB_PORT: '0',
    MODEL_STUB_CAPTURE: requestsPath,
    MODEL_STUB_MCP_GENERATION: randomUUID(),
    MODEL_STUB_MCP_REVISION: catalogueDigest([approvalJourneyTool()]),
    MODEL_STUB_PROXY_HOLD: fixture.holdPrivateTool ? held : released,
  };
  const args = ['--experimental-strip-types', 'infra/dev-stack/model-stub.ts'];
  const options: SpawnOptionsWithStdioTuple<'ignore', 'pipe', 'ignore'> = {
    env,
    stdio: ['ignore', 'pipe', 'ignore'],
  };
  const stub = spawn(process.execPath, args, options);
  let output = '';

  /** Preserve partial lines until the provider prints its assigned port. */
  function recordOutput(chunk: Buffer)
  {
    output += chunk.toString();
  }
  stub.stdout.on('data', recordOutput);

  /** Wait until the stub has published a local port. */
  function ready()
  {
    return stubAddress.test(output);
  }

  /** Forward the Computer's requests only to this test's local model. */
  function destination()
  {
    const port = stubAddress.exec(output)?.[1];
    if (!port)
      throw new Error('Model stub did not announce its port');
    return { host: loopback, port: Number(port) };
  }

  /** Read the model requests captured so far without waiting for the provider to exit. */
  function requests()
  {
    return readFile(requestsPath, 'utf8');
  }

  return { stub, ready, destination, requests };
}

/** Keep the chosen image, home volume and credential across container restarts. */
function runningComputer(
  launch: Awaited<ReturnType<typeof computerLauncher>>,
  credential: InstallationCredential,
)
{
  let container: string | undefined;
  let url = '';

  /** Prevent a command from running without the id of this test's Computer. */
  function currentId()
  {
    if (!container)
      throw new Error('Computer is not running');
    return container;
  }

  /** Remember the id before looking up the published port so cleanup can always remove it. */
  async function start()
  {
    container = await launch();
    const address = await docker('port', container, '8081/tcp');
    const port = Number(address.split(':')[1]);
    url = `http://${loopback}:${port}`;
  }

  /** Wait for HTTP readiness before installing credentials or checking the bridge. */
  async function healthy()
  {
    try {
      const response = await fetch(`${url}/health`);
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Send a replacement credential to the current container as the requested user. */
  async function install(token: InstallationCredential, uid = 0)
  {
    await installCredential(currentId(), token, uid);
  }

  /** Reinstall the initial token only after the new Computer reports readiness. */
  async function credentials()
  {
    await until(healthy, healthTimeoutMs);
    await install(credential);
  }

  /** Remove the container while preserving the named home volume for a restart. */
  async function remove()
  {
    if (container)
      await docker('rm', '-f', '-v', container);
  }

  /** Replace the container while keeping the same model stub and home volume. */
  async function restart()
  {
    await remove();
    await start();
    await credentials();
  }

  /** Resolve the current URL when a caller reconnects after a restart. */
  function address()
  {
    return url;
  }

  return { currentId, start, healthy, install, credentials, remove, restart, address };
}

/** Start an isolated Computer. Call close when the test finishes, even if an assertion fails. */
export async function uploadComputer(
  deliverCredential = true,
  nodeOptions = defaultNodeOptions,
  fixtureOptions: UploadComputerOptions = {},
)
{
  const capture = await mkdtemp(`${tmpdir()}/upload-requests-`);
  const model = modelStub(capture, fixtureOptions);
  let disk: string | undefined;
  let relay: Awaited<ReturnType<typeof tcpProxy>> | undefined;
  let computer: ReturnType<typeof runningComputer> | undefined;

  /** Release only this test's container, storage, local relay and captured requests. */
  async function close()
  {
    await computer?.remove();
    if (disk)
      await docker('volume', 'rm', disk);
    await relay?.close();
    model.stub.kill();
    const options = { recursive: true, force: true };
    await rm(capture, options);
  }

  try {
    const { issue, privateVerifier } = await computerIssuer(capture);
    const credential = await issue('token:test');
    disk = await docker('volume', 'create', `upload-disk-${randomUUID()}`);
    await until(model.ready);
    const gateway = await docker('network', 'inspect', 'bridge', '--format', gatewayAddress);
    relay = await tcpProxy(model.destination, gateway);
    const gatewayUrl = `http://${gateway}:${relay.port}`;
    const launch = await computerLauncher(disk, gatewayUrl, nodeOptions, fixtureOptions);
    const current = runningComputer(launch, credential);
    computer = current;
    await current.start();
    await until(current.healthy, healthTimeoutMs);
    if (deliverCredential)
      await current.credentials();

    const commands = computerCommands(current.currentId);
    return {
      /** Resolve the new loopback port after each restart. */
      get url()
      {
        return current.address();
      },
      /** Identify the current container for tests that inspect its running process. */
      get containerId()
      {
        return current.currentId();
      },
      close,
      install: current.install,
      issue,
      credential,
      privateVerifier,
      requests: model.requests,
      restart: current.restart,
      ...commands,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
