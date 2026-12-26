/** @file Check public registry replies and select tool addresses for review. */
import { z } from 'zod';

import { remoteEndpoint } from '@opencrane/isolation/network/address-policy';
import { messageJsonSchema } from '@opencrane/protocol-json';
import {
  maximumAddressLength, maximumDescriptionLength, maximumLabelLength, maximumResults,
} from '@opencrane/protocol-tools-installation';
import type { RegistryEntry } from '@opencrane/protocol-tools-installation/types';

/** Stop reading at one MiB even when the service omits a content length. */
const maximumBytes = 1024 * 1024;
/** Reject one listing if the registry supplies more than a hundred remote endpoints. */
const maximumRemotes = 100;
/** Limit both the requested page and the received list, including unsuitable entries. */
export const pageSize = 100;

/** Keep only listings the official registry still marks as active. */
const activeListing = 'active';
/** Only offer the HTTP transport that the remote tool client supports. */
const supportedTransport = 'streamable-http';
/** Skip addresses refused by Isolation but let unexpected failures reach Server. */
const invalidEndpoint = 'invalid_endpoint';

/** Check the list first so invalid candidates still count against the page limit. */
const candidates = z.array(messageJsonSchema);
const page = z.object({ servers: candidates.max(pageSize) });
type RegistryPage = z.output<typeof page>;

const text = z.string();
const trimmed = text.trim();
const nonEmpty = trimmed.min(1);
const boundedLabel = nonEmpty.max(maximumLabelLength);
const label = boundedLabel.regex(/^[^\p{Cc}\p{Cf}]+$/u);
const listing = z.object({
  server: z.object({
    name: label,
    version: label,
    description: text.max(maximumDescriptionLength),
    remotes: candidates.max(maximumRemotes),
  }),
  _meta: z.object({
    'io.modelcontextprotocol.registry/official': z.object({
      status: z.literal(activeListing),
      isLatest: z.literal(true),
    }),
  }),
});
const boundedAddress = text.max(maximumAddressLength);
const address = z.object({
  type: z.literal(supportedTransport),
  url: boundedAddress.regex(/^https:\/\/[^{}\p{Cf}]+$/iu),
});

/** Search never contacts a listed server. Registration still checks DNS and pins the address. */
function staticAddress(raw: z.output<typeof messageJsonSchema>): string | undefined
{
  const remote = address.safeParse(raw);
  if (!remote.success)
    return undefined;
  try {
    const endpoint = remoteEndpoint(remote.data.url);
    const host = endpoint.hostname;
    if (!host.includes('.') || host.endsWith('.'))
      return undefined;
    if (/\.(localhost|local|internal|invalid|test|home\.arpa)$/u.test(host))
      return undefined;
    if (endpoint.href.length <= maximumAddressLength)
      return endpoint.href;
  } catch (error) {
    if (!(error instanceof Error && error.message === invalidEndpoint))
      throw error;
  }
  return undefined;
}

/** Keep one listing per usable remote address and cap the number offered for review. */
export function matchingRows(servers: RegistryPage['servers']): RegistryEntry[]
{
  const seen = new Set<string>();
  const rows: RegistryEntry[] = [];
  for (const candidate of servers) {
    const entry = listing.safeParse(candidate);
    if (!entry.success)
      continue;
    const { name, version, description, remotes } = entry.data.server;
    for (const remote of remotes) {
      const locator = staticAddress(remote);
      if (!locator || seen.has(locator))
        continue;
      seen.add(locator);
      const result = { name, version, description, locator };
      rows.push(result);
      if (rows.length === maximumResults)
        return rows;
    }
  }
  return rows;
}

/** Bound registry response size before parsing JSON supplied by an external service. */
export async function readPage(response: Response): Promise<RegistryPage>
{
  const contentType = response.headers.get('content-type');
  if (response.status !== 200 || !contentType || !/^application\/json(?:;|$)/iu.test(contentType)) {
    await response.body?.cancel();
    throw new Error('Registry refused the search');
  }
  if (!response.body)
    throw new Error('Missing registry response');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done)
        break;
      bytes += chunk.value.length;
      if (bytes > maximumBytes)
        throw new Error('Registry page too large');
      chunks.push(chunk.value);
    }
    const buffer = Buffer.concat(chunks);
    const body = buffer.toString('utf8');
    return page.parse(JSON.parse(body));
  } finally {
    await reader.cancel();
  }
}
