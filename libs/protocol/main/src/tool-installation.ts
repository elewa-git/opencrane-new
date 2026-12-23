import { z } from 'zod';

const registryEntrySchema = z.object({
  name: z.string().min(1).max(200),
  version: z.string().min(1).max(200),
  description: z.string().max(500),
  locator: z.url().max(2048).startsWith('https://'),
});
export const registrySearchReplySchema = z.object({ rows: z.array(registryEntrySchema).max(20) });
export type RegistryEntry = z.infer<typeof registryEntrySchema>;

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

export type DiscoveryStatus = z.infer<typeof mcpDiscoveryStatusSchema>;

export const remoteRegistrationReplySchema = z.object({ changeRef: z.string() });
export const hostedRegistrationReplySchema = z.object({ serverId: z.string(), changeRef: z.string() });
export const hostedChangeReplySchema = z.object({ status: z.enum(['applied', 'unknown']), serverId: z.string().optional() });
