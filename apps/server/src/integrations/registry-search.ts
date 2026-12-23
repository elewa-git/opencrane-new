import { remoteEndpoint } from '@opencrane/isolation';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

const query = z.strictObject({
  search: z.string().regex(/^[^\p{Cc}\p{Cf}]+$/u).trim().min(2).max(80),
});
const maximumBytes = 1024 * 1024;
const maximumRows = 20;
const pageSize = 100;
const page = z.object({ servers: z.array(z.unknown()).max(pageSize) });
const label = z.string().trim().min(1).max(200).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const listing = z.object({
  server: z.object({
    name: label,
    version: label,
    description: z.string().max(500),
    remotes: z.array(z.unknown()).max(100),
  }),
  _meta: z.object({
    'io.modelcontextprotocol.registry/official': z.object({
      status: z.literal('active'),
      isLatest: z.literal(true),
    }),
  }),
});
const address = z.object({
  type: z.literal('streamable-http'),
  url: z.string().max(2048).regex(/^https:\/\/[^{}\p{Cf}]+$/iu),
});

/** Search never contacts a listed server. Registration still checks DNS and pins the address. */
function staticAddress(raw: unknown) {
  const remote = address.safeParse(raw);
  if (!remote.success) return;
  try {
    const endpoint = remoteEndpoint(remote.data.url);
    const host = endpoint.hostname;
    if (!host.includes('.') || host.endsWith('.')) return;
    if (/\.(localhost|local|internal|invalid|test|home\.arpa)$/u.test(host)) return;
    if (endpoint.href.length <= 2048) return endpoint.href;
  } catch (error) {
    if (!(error instanceof Error && error.message === 'invalid_endpoint')) throw error;
  }
  return undefined;
}

/** Keep one listing per usable remote address and cap the number offered for review. */
function matchingRows(servers: unknown[]) {
  const seen = new Set<string>();
  const rows = [];
  for (const candidate of servers) {
    const entry = listing.safeParse(candidate);
    if (!entry.success) continue;
    const { name, version, description, remotes } = entry.data.server;
    for (const remote of remotes) {
      const locator = staticAddress(remote);
      if (!locator || seen.has(locator)) continue;
      seen.add(locator);
      rows.push({ name, version, description, locator });
      if (rows.length === maximumRows) return rows;
    }
  }
  return rows;
}

/** Bound registry response size before parsing JSON supplied by an external service. */
async function readPage(response: Response) {
  const contentType = response.headers.get('content-type') ?? '';
  if (response.status !== 200 || !/^application\/json(?:;|$)/iu.test(contentType)) {
    await response.body?.cancel();
    throw new Error('Registry refused the search');
  }
  if (!response.body) throw new Error('Missing registry response');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > maximumBytes) throw new Error('Registry page too large');
      chunks.push(chunk.value);
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return page.parse(value);
  } finally {
    await reader.cancel();
  }
}

/** Look up the latest public MCP listings without registering or approving any server. */
export async function searchRegistry(request: FastifyRequest, reply: FastifyReply) {
  const { search } = query.parse(request.query);
  const target = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
  target.searchParams.set('search', search);
  target.searchParams.set('version', 'latest');
  target.searchParams.set('limit', String(pageSize));
  const options: RequestInit = {
    signal: AbortSignal.timeout(5000),
    credentials: 'omit',
    redirect: 'error',
    headers: { accept: 'application/json' },
  };
  try {
    const response = await fetch(target, options);
    const result = await readPage(response);
    const rows = matchingRows(result.servers);
    return reply.send({ rows });
  } catch (error) {
    // A provider error can include the search or response text. Log only its category.
    const cause = error instanceof Error ? error.name : 'unknown';
    request.log.warn({ operation: 'mcp-registry.search', cause }, 'Registry search unavailable');
    return reply.code(503).send({ status: 'unavailable' });
  }
}
