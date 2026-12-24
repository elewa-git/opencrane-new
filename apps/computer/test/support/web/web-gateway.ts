import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as secureServer } from 'node:https';
import { connect, type Socket } from 'node:net';

const exec = promisify(execFile);
export async function webGateway() {
  const directory = await mkdtemp(`${tmpdir()}/web-gateway-`);
  const credentials = await websiteCredentials(directory);
  const sockets = new Set<Socket>();
  const destinations: string[] = [];
  const requests: string[] = [];
  const tunnels: string[] = [];
  const headerNames: string[] = [];
  function track(socket: Socket) {
    sockets.add(socket);
  }
  const page = websitePage(requests, headerNames);
  const website = secureServer(credentials, page);
  website.on('connection', track);
  website.listen(0, '127.0.0.1');
  await once(website, 'listening');
  const siteAddress = website.address();
  if (!siteAddress || typeof siteAddress === 'string') {
    throw new Error('No website');
  }
  const sitePort = siteAddress.port;
  function capability(request: IncomingMessage, response: ServerResponse) {
    const chunks: Buffer[] = [];
    function data(chunk: Buffer) {
      chunks.push(chunk);
    }
    function end() {
      const body = Buffer.concat(chunks);
      const text = body.toString('utf8');
      destinations.push(text);
      response.setHeader('content-type', 'application/json');
      response.end('{"value":"test-pass"}');
    }
    request.on('data', data);
    request.on('end', end);
  }
  const gateway = createServer(capability);
  function tunnel(request: IncomingMessage, incoming: Socket, head: Buffer) {
    if (request.url) tunnels.push(request.url);
    if (request.url === 'silent.example.com:443') {
      // Accept the tunnel but leave the client waiting for the website's certificate.
      incoming.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      incoming.resume();
      return;
    }
    if (request.url !== 'example.com:443') {
      incoming.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    const outgoing = connect(sitePort, '127.0.0.1');
    track(outgoing);
    function closePair() {
      incoming.destroy();
      outgoing.destroy();
    }
    // Close both sockets when a peer leaves, including after the HTTPS reply is complete.
    incoming.on('error', closePair);
    outgoing.on('error', closePair);
    incoming.on('close', closePair);
    outgoing.on('close', closePair);
    function ready() {
      incoming.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) {
        outgoing.write(head);
      }
      incoming.pipe(outgoing);
      outgoing.pipe(incoming);
    }
    outgoing.on('connect', ready);
  }
  gateway.on('connect', tunnel);
  gateway.on('connection', track);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  const address = gateway.address();
  if (!address || typeof address === 'string') {
    throw new Error('No gateway');
  }
  const gatewayPort = address.port;
  function run(url: string, timeout = 5000) {
    return runWebRequest(url, `http://127.0.0.1:${gatewayPort}`, `${directory}/cert`, timeout);
  }
  async function close() {
    for (const socket of sockets) {
      socket.destroy();
    }
    const siteClosed = once(website, 'close');
    const gatewayClosed = once(gateway, 'close');
    website.close();
    gateway.close();
    await Promise.all([siteClosed, gatewayClosed]);
    await rm(directory, { recursive: true, force: true });
  }
  return { run, close, destinations, requests, tunnels, headerNames };
}

async function websiteCredentials(directory: string) {
  const credentials = ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', `${directory}/key`, '-out', `${directory}/cert`, '-days', '1',
    '-subj', '/CN=example.com', '-addext', 'subjectAltName=DNS:example.com'];
  await exec('openssl', credentials);
  const key = await readFile(`${directory}/key`);
  const cert = await readFile(`${directory}/cert`);
  return { key, cert };
}

async function runWebRequest(url: string, gateway: string, certificate: string, timeout: number) {
  const script = `
import { fetchThroughGateway } from './apps/computer/src/web/web-fetch.ts';
const grant = { computer: 'fixture-computer', token: 'fixture-turn', turnId: 'turn',
  expires: Date.now() + 60000 };
try {
  const result = await fetchThroughGateway({ url: process.argv[1], thread: 'thread', grant,
    gateway: process.argv[2], signal: AbortSignal.timeout(Number(process.argv[3])) });
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stdout.write(JSON.stringify({ error: error.message }));
}
`;
  const args = ['--experimental-strip-types', '--input-type=module', '-e', script,
    url, gateway, String(timeout)];
  const env = { ...process.env, NODE_EXTRA_CA_CERTS: certificate };
  const result = await exec(process.execPath, args, { env, timeout: 10_000 });
  const value: unknown = JSON.parse(result.stdout);
  return value;
}

function websitePage(requests: string[], headerNames: string[]) {
  function page(request: IncomingMessage, response: ServerResponse) {
    requests.push(request.url ?? '');
    headerNames.push(...Object.keys(request.headers));
    if (request.url === '/slow') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.write('partial reply');
      return;
    }
    if (request.url === '/approved-redirect') {
      response.writeHead(302, { location: '/page' });
      response.end();
      return;
    }
    if (request.url === '/redirect') {
      response.writeHead(302, { location: 'https://blocked.example.org/page' });
      response.end();
    } else {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('Example website through the gateway.');
    }
  }
  return page;
}
