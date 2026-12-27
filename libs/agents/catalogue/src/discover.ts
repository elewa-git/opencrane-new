/** @file Ask Gateway for the server description and each page of tools before review. */
import { losslessJson } from '@opencrane/events-json';
import { maxCatalogueLifetimeMs } from '@opencrane/events-tools-catalogue';
import { catalogueDigest } from '@opencrane/events-tools-revisions';
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { _originalDefinitions, _validateTool } from '@opencrane/tools-discovery/definitions';
import * as inventory from '@opencrane/tools-discovery/types';
import * as checks from '@opencrane/tools-discovery/validation';

/** Leave room for metadata and digests in the event store's one MiB envelope. */
const limits = {
  /** Reject oversized discovery replies before fetching the first page. */
  discoveryBytes: 64 * 1024,
  /** Stop a server from supplying pages indefinitely. */
  pages: 10,
  /** Bound each tool before inspecting the supplied schema. */
  definitionBytes: 32 * 1024,
  /** Count accepted and rejected definitions towards the same limit. */
  totalBytes: 512 * 1024,
  /** Include the original discovery reply and rejection details in the final check. */
  snapshotBytes: 900 * 1024,
} as const;

/**
 * Gather every page before handing the catalogue to a reviewer.
 * Keep the exact tool JSON and count each lifetime from the first request.
 * An individual refusal can be recorded, but an incomplete list cannot be trusted.
 */
export async function discoverInventory(call: inventory.InventoryCall)
{
  const checkedAt = new Date().toISOString();
  const startedAt = Date.parse(checkedAt);
  const discoveryJson = await call(InventoryMethod.Discover);
  const discoverResult = checks.discovery.parse(JSON.parse(discoveryJson));
  _requireSize(JSON.stringify(discoverResult), limits.discoveryBytes);
  if (!discoverResult.supportedVersions.includes(toolProtocolVersion))
    throw new Error(inventory.InventoryFailure.Protocol);

  let expiresAt = startedAt + Math.min(discoverResult.ttlMs, maxCatalogueLifetimeMs);
  const tools: inventory.AcceptedTool[] = [];
  const rejectedTools: inventory.RejectedTool[] = [];
  const names = new Set<string>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let bytes = 0;

  for (let page = 0; page < limits.pages; page++)
  {
    const raw = await call(InventoryMethod.List, cursor);
    const definitions = _originalDefinitions(raw);
    const result = checks.page.parse(JSON.parse(raw));
    expiresAt = Math.min(expiresAt, startedAt + result.ttlMs);

    for (const [index, rawTool] of result.tools.entries())
    {
      const json = losslessJson(definitions[index]!.canonical);
      const size = Buffer.byteLength(json.canonical);
      bytes += size;
      if (bytes > limits.totalBytes || size > limits.definitionBytes)
        throw new Error(inventory.InventoryFailure.Size);

      const checked = _validateTool(rawTool, json);
      if (!checked.success)
      {
        const rejected = { ...checked.rejection, revision: json.digest };
        rejectedTools.push(rejected);
        continue;
      }

      const definition = checked.definition;
      if (names.has(definition.name))
        throw new Error(inventory.InventoryFailure.Duplicate);

      names.add(definition.name);
      const { readOnlyHint, destructiveHint } = definition.annotations ?? {};
      const accepted = {
        name: definition.name,
        revision: json.digest,
        reviewed: false,
        readOnly: readOnlyHint === true,
        destructive: destructiveHint === true,
        definition: json.canonical,
        ...checked.declarations,
      };
      tools.push(accepted);
    }

    cursor = result.nextCursor;
    if (!cursor)
    {
      const identity = discoverResult._meta['io.modelcontextprotocol/serverInfo'];
      const serverInfo = { name: identity.name, version: identity.version };
      const snapshot = {
        checkedAt,
        expiresAt: new Date(expiresAt).toISOString(),
        toolCount: tools.length,
        tools,
        rejectedTools,
        discoverResult: losslessJson(discoveryJson).canonical,
        serverInfo,
        schemaDigest: catalogueDigest(tools),
      };
      _requireSize(JSON.stringify(snapshot), limits.snapshotBytes);
      return snapshot;
    }

    if (cursors.has(cursor))
      throw new Error(inventory.InventoryFailure.Pagination);

    cursors.add(cursor);
  }

  throw new Error(inventory.InventoryFailure.Pagination);
}

/** Size limits apply to the UTF-8 bytes sent to the event store. */
function _requireSize(text: string, maximumBytes: number)
{
  if (Buffer.byteLength(text) > maximumBytes)
    throw new Error(inventory.InventoryFailure.Size);
}
