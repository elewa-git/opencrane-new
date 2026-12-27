/** @file Identify a saved tool server without showing a private URL path or the entire digest. */
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { integrationRowSchema } from '@opencrane/protocol-tools-register';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';

import type { McpCatalogueRow } from './mcp-catalogue.types.ts';

const sourceKinds = integrationRowSchema.shape.source.shape.kind.enum;
const noDigest = '';
const imageSeparator = '@sha256:';
const imageDigestLength = 64;
const visibleDigestLength = 12;

/** Capitalise the first letter of each word in a fallback server name. */
function initialCapital(letter: string)
{
  return letter.toUpperCase();
}

/** Build a readable label from the registration ID until discovery supplies a name. */
export function fallbackServerName(serverId: string): string
{
  const identifier = serverId.replace(/^mcp[-_]/u, '');
  const value = identifier.replaceAll(/[-_]+/gu, ' ');
  return value.replace(/\b\p{L}/gu, initialCapital);
}

/** Identify a catalogue entry, remote host or pinned image without exposing a private URL. */
export function catalogueSource(row: McpCatalogueRow): IntegrationRow['source']
{
  if (row.catalogue_ref !== null)
    return { kind: sourceKinds.catalogue, label: 'Catalogue', detail: row.catalogue_ref };
  if (row.source_kind === ToolServerSource.Remote)
  {
    const endpoint = new URL(row.locator);
    return { kind: sourceKinds.remote_url, label: 'Remote URL', detail: endpoint.host };
  }
  const [image = row.locator, digest = noDigest] = row.locator.split(imageSeparator);
  const prefix = digest.slice(0, visibleDigestLength);
  const detail = image + imageSeparator + prefix + '…';
  return { kind: sourceKinds.package, label: 'Package', detail };
}

/** Show a hosted image digest when the server has supplied no version. */
export function serverVersion(row: McpCatalogueRow): string
{
  if (row.server_version !== null && row.server_version !== undefined)
  {
    return row.server_version;
  }
  if (row.source_kind === ToolServerSource.Hosted)
  {
    const start = -imageDigestLength;
    const prefix = row.locator.slice(start, start + visibleDigestLength);
    return `Digest ${prefix}`;
  }
  return 'Version not provided';
}
