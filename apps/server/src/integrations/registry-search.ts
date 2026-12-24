/** @file Ask the public MCP Registry for listings after checking the search term. */
import { pageSize, matchingRows, readPage } from '@opencrane/tools-catalogue/registry-search';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { query } from '@opencrane/protocol-tools-installation/registry-query';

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
