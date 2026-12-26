/** @file Relay private service ports to the models process in Compose and the packaged Pod. */

import { recordGatewayExit } from '../package/pilot-writers.ts';
import { requireFleetStandInProvider } from './journey-guard.ts';
import { requirePackageProviderDestination } from '../package/model-settings.ts';
import { privateLaunch } from './private-approval.ts';
import { startConnectionCustodyBridge } from './connection-custody-bridge.ts';
// The pinned gateway binds wildcard sockets. Keep them inside Compose; only
// loopback Docker publications and the private k3d relay can reach this stack.
import { networkInterfaces } from 'node:os';
import { createConnection, createServer, type Socket, type Server } from 'node:net';

const { packaged, forward } = privateLaunch(process.argv);
const sockets = new Set<Socket>();
const servers: Server[] = [];
const realProvider = process.env['DEV_REAL_PROVIDER'] === '1';
const packagedProvider = process.env['PACKAGE_PROVIDER_MODE'] === '1';
const qualification = process.env['PACKAGE_PROVIDER_QUALIFICATION'] === '1';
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
for (const name of forwardedPorts) {
  const port = Number(process.env[name]);
  // These existing listeners bind loopback. Forward the container interfaces
  // without widening their production listeners or changing the owner stack.
  for (const address of Object.values(networkInterfaces()).flat()) {
    if (!address || address.internal || address.family !== 'IPv4') continue;
    const server = createServer(incoming => {
      const outgoing = createConnection({ host: '127.0.0.1', port });
      for (const socket of [incoming, outgoing]) {
        sockets.add(socket);
        socket.on('error', () => { incoming.destroy(); outgoing.destroy(); });
        socket.on('close', () => sockets.delete(socket));
      }
      incoming.pipe(outgoing).pipe(incoming);
    }).listen(port, address.address);
    servers.push(server);
  }
}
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
