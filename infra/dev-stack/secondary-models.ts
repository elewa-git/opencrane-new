/** @file Relay private service ports to the models process in Compose and the packaged Pod. */

import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';

import { requirePackageProviderDestination } from '../package/model-settings.ts';
import { recordGatewayExit } from '../package/pilot-writers.ts';
import { startConnectionCustodyBridge } from './connection-custody-bridge.ts';
import { requireFleetStandInProvider } from './journey-guard.ts';
import { privateLaunch } from './private-approval.ts';

const enabled = '1';
const ipv4 = 'IPv4';
const loopback = '127.0.0.1';
const { packaged, forward } = privateLaunch(process.argv);
const sockets = new Set<Socket>();
const servers: Server[] = [];
const realProvider = process.env['DEV_REAL_PROVIDER'] === enabled;
const packagedProvider = process.env['PACKAGE_PROVIDER_MODE'] === enabled;
const qualification = process.env['PACKAGE_PROVIDER_QUALIFICATION'] === enabled;
requirePackageProviderDestination(process.env);
requireFleetStandInProvider(realProvider || (packagedProvider && !qualification));
const localStandIn = !realProvider && !packagedProvider;
const forwardedPorts = [
  'BUDGET_SETTLEMENT_PORT', 'MODEL_READINESS_PORT', 'GATEWAY_MAINTENANCE_PORT',
];
// Only Compose needs to reach Server across network namespaces. The packaged
// containers already share loopback. Never relay the Approver listener.
if (forward)
  forwardedPorts.push('GATEWAY_COMMAND_PORT', 'GATEWAY_KEY_CHECK_PORT');
if (localStandIn) {
  forwardedPorts.push('MODEL_STUB_PORT');
}

/** Connect both directions and close the pair when either socket fails. */
function relay(incoming: Socket, port: number)
{
  const destination = { host: loopback, port };
  const outgoing = createConnection(destination);

  /** Never keep forwarding data after losing one side of the connection. */
  function disconnect()
  {
    incoming.destroy();
    outgoing.destroy();
  }

  for (const socket of [incoming, outgoing]) {
    sockets.add(socket);
    socket.on('error', disconnect);

    /** Release each socket independently when its close event arrives. */
    function forget()
    {
      sockets.delete(socket);
    }

    socket.on('close', forget);
  }
  incoming.pipe(outgoing);
  outgoing.pipe(incoming);
}

/** Forward only the container's external IPv4 interfaces to the loopback listener. */
function openRelays(port: number)
{
  const interfaces = Object.values(networkInterfaces());
  const addresses = interfaces.flat();

  /** Keep the destination port fixed for the lifetime of this relay. */
  function connect(incoming: Socket)
  {
    relay(incoming, port);
  }

  for (const address of addresses) {
    if (!address || address.internal || address.family !== ipv4)
      continue;
    const server = createServer(connect);
    server.listen(port, address.address);
    servers.push(server);
  }
}

// Keep the pinned gateway inside Compose, reachable only through its
// loopback Docker publications and the private k3d relay.
for (const name of forwardedPorts)
  openRelays(Number(process.env[name]));

let terminating = false;

/** Stop accepting private traffic before the writer releases its database session. */
function closeRelays()
{
  for (const server of servers)
    server.close();
  for (const socket of sockets)
    socket.destroy();
}

/** Only normal Pod termination can supply evidence for a scheduled backup. */
function terminate()
{
  terminating = true;
  closeRelays();
}

process.once('SIGTERM', terminate);
process.once('SIGINT', closeRelays);

const custodySocket = process.env['CONNECTION_CUSTODY_SOCKET'];
if (custodySocket) {
  await startConnectionCustodyBridge(custodySocket, Number(process.env['CUSTODY_PROXY_PORT']));
}
const memorySocket = process.env['MEMORY_MCP_SOCKET'];
if (memorySocket) {
  await startConnectionCustodyBridge(memorySocket, Number(process.env['SERVER_PORT']));
}
if (localStandIn) {
  const { startModelStub } = await import('./model-stub.ts');
  startModelStub();
}
await import('./private-services.ts');
if (packaged)
  await recordGatewayExit('/dev/termination-log', terminating, process.exitCode);
