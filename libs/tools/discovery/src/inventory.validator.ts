/**
 * @file Check each reply from the untrusted tool server before recording a catalogue.
 * Keep the accepted fields in step with the saved tool declaration.
 */
import { z } from 'zod';

import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

/** Reuse the event's declaration rules when checking new definitions. */
const discoveredTool = mcpServerDiscoveredDataSchema.shape.tools.unwrap().element;

/** Check a supplied cost against the same limit used when reading saved events. */
export const costDeclaration = discoveredTool.shape.costCents.unwrap();

/** Earlier reviews may omit the extra approval step. */
const savedReview = discoveredTool.shape.review.unwrap();

/** New declarations must specify whether an extra approval step is needed. */
export const reviewDeclaration = savedReview.extend({ stepUp: z.boolean() });

/** Bound each server name and version before storing the discovery reply. */
const text = z.string().min(1).max(200);

/** Both discovery and individual pages must say when their contents expire. */
const cache = {
  resultType: z.literal('complete'),
  ttlMs: z.int().nonnegative(),
  cacheScope: z.enum(['public', 'private']),
};

/** Keep extra server fields in the original evidence. */
const serverInfo = z.object({ name: text, version: text }).passthrough();

/** Require tool support and a server identity in the first reply. */
export const discovery = z.object({
  ...cache,
  supportedVersions: z.array(text).min(1).max(20),
  capabilities: z.object({ tools: z.record(z.string(), z.unknown()) }).passthrough(),
  _meta: z.object({ 'io.modelcontextprotocol/serverInfo': serverInfo }).passthrough(),
}).passthrough();

/** Accept a page of up to 100 tools and check each definition separately. */
export const page = z.object({
  ...cache,
  tools: z.array(z.unknown()).max(100),
  nextCursor: z.string().min(1).max(4096).optional(),
}).passthrough();

/** Prevent a tool name from replacing a built-in property on a JavaScript object. */
function _safeName(name: string)
{
  return name !== 'constructor' && name !== '__proto__';
}

/** The caller supplies one object of named arguments. */
function _acceptsObject(schema: Record<string, unknown>)
{
  return schema['type'] === 'object';
}

/** Reuse the same rule to decide whether to name a rejected tool. */
export const toolName = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/u).refine(_safeName);

/** Accept optional MCP metadata prefixes and their local names. */
const metaKey = z.string().regex(/^(?:[A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\/)?(?:[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?)?$/u);

/** Read the server's hints without treating them as permissions. */
const annotations = z.object({
  title: z.string().optional(),
  readOnlyHint: z.boolean().optional(),
  destructiveHint: z.boolean().optional(),
  idempotentHint: z.boolean().optional(),
  openWorldHint: z.boolean().optional(),
}).passthrough();

/** Check each icon's address and display details without fetching it. */
const icon = z.object({
  src: z.string().regex(/^[^\s\p{Cc}]+$/u).pipe(z.url()),
  mimeType: z.string().optional(),
  sizes: z.array(z.string()).optional(),
  theme: z.enum(['light', 'dark']).optional(),
}).passthrough();

/** Leave JSON Schema validation to the compiler for the requested draft. */
const schema = z.record(z.string(), z.unknown());

/** Keep optional fields in the definition that the admin will review. */
export const tool = z.object({
  name: toolName,
  title: z.string().optional(),
  inputSchema: schema.refine(_acceptsObject),
  outputSchema: schema.optional(),
  description: z.string().max(16_384).optional(),
  annotations: annotations.optional(),
  icons: z.array(icon).optional(),
  _meta: z.record(metaKey, z.unknown()).optional(),
}).passthrough();
