/** @file Check registry, registration and discovery replies before Web updates installation progress. */
import { z } from 'zod';

const registryEntrySchema = z.object({
  name: z.string().min(1).max(200),
  version: z.string().min(1).max(200),
  description: z.string().max(500),
  locator: z.url().max(2048).startsWith('https://'),
});
/** Limit the registry list to the HTTPS addresses Web can offer for installation. */
export const registrySearchReplySchema = z.object({ rows: z.array(registryEntrySchema).max(20) });
/** Describe one checked name, version, description and source address. */
export type RegistryEntry = z.infer<typeof registryEntrySchema>;

/** Read the latest tool list and keep older replies without complete definitions usable. */
export const mcpDiscoveryStatusSchema = z.object({
  serverId: z.string(),
  changeRef: z.string(),
  state: z.enum(['checking', 'needs_input', 'failed']),
  reason: z.string().optional(),
  inventory: z.object({
    schemaDigest: z.string(),
    serverInfo: z.object({
      name: z.string(),
      version: z.string(),
    }).default({ name: 'Server', version: 'Version not provided' }),
    tools: z.array(z.object({
      name: z.string(),
      revision: z.string(),
      definition: z.string().default('Definition not stored; rediscovery required.'),
      readOnly: z.boolean().default(false),
      destructive: z.boolean().default(false),
    })).default([]),
  }).optional(),
});

/** Describe the state Web can display while it waits for a tool review. */
export type DiscoveryStatus = z.infer<typeof mcpDiscoveryStatusSchema>;

/** Identify the request to register an existing remote server. */
export const remoteRegistrationReplySchema = z.object({ changeRef: z.string() });
/** Require the server identifier as well as the request for a hosted installation. */
export const hostedRegistrationReplySchema = z.object({ serverId: z.string(), changeRef: z.string() });
/** Keep a confirmed change separate from one whose outcome is still uncertain. */
export const hostedChangeReplySchema = z.object({ status: z.enum(['applied', 'unknown']), serverId: z.string().optional() });
