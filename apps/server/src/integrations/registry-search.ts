/** @file Ask the public MCP Registry for listings after checking the search term. */
import type { FastifyReply, FastifyRequest } from 'fastify';

import { registryQuerySchema } from '@opencrane/protocol-tools-installation/registry-query';
import { pageSize, matchingRows, readPage } from '@opencrane/tools-catalogue/registry-search';

/** Direct every lookup to the official public registry. */
const registryUrl = 'https://registry.modelcontextprotocol.io/v0.1/servers';
/** Bound the wait for an external page, including its response body. */
const registryTimeoutMs = 5000;
/** Keep failed lookups identifiable without logging the search term or provider reply. */
const RegistryFailure = {
  /** Distinguish a failed request from a valid empty search result. */
  Unavailable: 'unavailable',
  /** Group registry errors in the server log. */
  LogName: 'mcp-registry.search',
} as const;

/** Look up the latest public MCP listings without registering or approving any server. */
export async function searchRegistry(request: FastifyRequest, reply: FastifyReply)
{
  const { search } = registryQuerySchema.parse(request.query);
  const target = new URL(registryUrl);
  target.searchParams.set('search', search);
  target.searchParams.set('version', 'latest');
  target.searchParams.set('limit', String(pageSize));
  const options: RequestInit = {
    signal: AbortSignal.timeout(registryTimeoutMs),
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
    const cause = error instanceof Error ? error.name : typeof error;
    const details = { operation: RegistryFailure.LogName, cause };
    request.log.warn(details, 'Registry search unavailable');
    const failure = { status: RegistryFailure.Unavailable };
    reply.code(503);
    return reply.send(failure);
  }
}
