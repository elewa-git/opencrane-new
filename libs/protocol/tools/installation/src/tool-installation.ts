/** @file Check registry and registration replies before Web updates installation progress. */
import { z } from 'zod';

/** Name and version each fit in one registry result. */
export const maximumLabelLength = 200;
/** Bound the description shown alongside a result. */
export const maximumDescriptionLength = 500;
/** Limit the full address Web can offer for registration. */
export const maximumAddressLength = 2048;
/** Keep one search reply to the first twenty results. */
export const maximumResults = 20;
/** Keep discovery progress separate from permission to run a tool. */
const discoveryStates = ['checking', 'needs_input', 'failed'] as const;
/** A lost reply needs a status check before Web can assume that the change was saved. */
const hostedOutcomes = ['applied', 'unknown'] as const;
/** Explain why an older tool still needs to be discovered again. */
const missingDefinition = 'Definition not stored; rediscovery required.';
/** Supply labels for a saved inventory that predates server version details. */
const missingServerInfo = { name: 'Server', version: 'Version not provided' };

const text = z.string();
const nonEmpty = text.min(1);
const label = nonEmpty.max(maximumLabelLength);
const url = z.url();
const address = url.max(maximumAddressLength);
const registryEntrySchema = z.object({
  name: label,
  version: label,
  description: text.max(maximumDescriptionLength),
  locator: address.startsWith('https://'),
});
const results = z.array(registryEntrySchema);

/** Limit the registry list to the HTTPS addresses Web can offer for installation. */
export const registrySearchReplySchema = z.object({ rows: results.max(maximumResults) });

const serverInfo = z.object({ name: text, version: text });
const flag = z.boolean();
const tool = z.object({
  name: text,
  revision: text,
  definition: text.default(missingDefinition),
  readOnly: flag.default(false),
  destructive: flag.default(false),
});
const tools = z.array(tool);
const inventory = z.object({
  schemaDigest: text,
  serverInfo: serverInfo.default(missingServerInfo),
  tools: tools.default([]),
});

/** Read the latest tool list and keep older replies without complete definitions usable. */
export const mcpDiscoveryStatusSchema = z.object({
  serverId: text,
  changeRef: text,
  state: z.enum(discoveryStates),
  reason: text.optional(),
  inventory: inventory.optional(),
});

/** Identify the request to register an existing remote server. */
export const remoteRegistrationReplySchema = z.object({ changeRef: text });

/** Require the server identifier as well as the request for a hosted installation. */
export const hostedRegistrationReplySchema = z.object({ serverId: text, changeRef: text });

/** Keep a confirmed change separate from one whose outcome is still uncertain. */
export const hostedChangeReplySchema = z.object({
  status: z.enum(hostedOutcomes),
  serverId: text.optional(),
});
