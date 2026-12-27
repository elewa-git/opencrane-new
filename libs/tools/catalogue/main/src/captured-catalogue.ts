/**
 * @file Check a tool list just read from a server against the one an administrator reviewed.
 */
import { revisionContract, validateMcpCatalogue } from '@opencrane/events-tools-revisions';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import type { Catalogue } from './models/catalogue-watch.model.ts';

/** Compare both tool definitions and the declared revision contract. */
export function catalogueChanged(catalogue: Catalogue, previous: Catalogue) {
  const currentContract = revisionContract(catalogue.discoverResult);
  const savedContract = revisionContract(previous.discoverResult);
  // Save withdrawn or changed dispatch promises even when every tool is identical.
  return catalogue.schemaDigest !== previous.schemaDigest || currentContract !== savedContract;
}

/** Reject evidence that has already expired. */
export function requireCaptureCurrent(catalogue: Catalogue, serverId: string,
  policy: Awaited<ReturnType<typeof readToolPolicy>>) {
  checkedCapture(catalogue, serverId, policy);
  if (!policy.catalogue || catalogueChanged(catalogue, policy.catalogue)) {
    throw new Error('Catalogue changed before capture was saved');
  }
}

/** Validate each catalogue before using its review information. */
export function checkedCapture(captured: Catalogue, serverId: string,
  policy: Awaited<ReturnType<typeof readToolPolicy>>) {
  if (Buffer.byteLength(JSON.stringify(captured)) > 900 * 1024) {
    throw new Error('Catalogue inventory limit');
  }
  const catalogue = mcpServerDiscoveredDataSchema.parse(captured);
  if (catalogue.serverId !== serverId || catalogue.connectionId !== policy.connectionId ||
      catalogue.accountMode !== policy.accountMode || !catalogue.checkedAt || !catalogue.expiresAt) {
    throw new Error('Captured catalogue identity mismatch');
  }
  validateMcpCatalogue(catalogue);
  return catalogue;
}
