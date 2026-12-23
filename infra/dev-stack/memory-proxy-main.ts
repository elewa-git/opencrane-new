import { rm } from 'node:fs/promises';
import { startMemoryProxy } from './memory-proxy.ts';

process.umask(0o077);
const socketPath = process.env['MEMORY_MCP_SOCKET'];
const port = Number(process.env['SERVER_PORT']);
if (!socketPath || !Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('Memory proxy settings required');
}
await rm(socketPath, { force: true });
const server = await startMemoryProxy(socketPath, port);
function close() {
  server.closeAllConnections();
  server.close();
}
process.once('SIGTERM', close);
process.once('SIGINT', close);
