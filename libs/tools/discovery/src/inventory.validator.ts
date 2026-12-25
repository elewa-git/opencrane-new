/**
 * @file Check each reply from the untrusted tool server before recording a catalogue.
 * Keep the accepted fields in step with the saved tool declaration.
 */
import { z } from 'zod';

import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { messageJsonSchema } from '@opencrane/protocol-json';

import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { InputKind } from './inventory.types.ts';

/** Reuse the event's declaration rules when checking new definitions. */
const discoveredTool = mcpServerDiscoveredDataSchema.shape.tools.unwrap().element;

/** Check a supplied cost against the same limit used when reading saved events. */
export const costDeclaration = discoveredTool.shape.costCents.unwrap();

/** Earlier reviews may omit the extra approval step. */
const savedReview = discoveredTool.shape.review.unwrap();

/** New declarations must specify whether an extra approval step is needed. */
export const reviewDeclaration = savedReview.extend({ stepUp: z.boolean() });

const maxLabelLength = 200;
const maxVersions = 20;
const maxPageSize = 100;
const maxCursorLength = 4096;
const maxDescriptionLength = 16_384;
const text = z.string();
const flag = z.boolean();
const integer = z.int();
const nonEmpty = text.min(1);
const label = nonEmpty.max(maxLabelLength);
const jsonFields = z.record(text, messageJsonSchema);

/** A complete reply may advertise either a shared or a private cache. */
const CacheScope = {
  /** Allow a shared cache to keep the result. */
  Public: 'public',
  /** Keep the result in the requesting client's cache. */
  Private: 'private',
} as const;

const completeReply = 'complete';

/** Both discovery and individual pages must say when their contents expire. */
const cache = {
  resultType: z.literal(completeReply),
  ttlMs: integer.nonnegative(),
  cacheScope: z.enum(Object.values(CacheScope)),
};

const identity = z.object({ name: label, version: label });
const serverInfo = identity.catchall(messageJsonSchema);
const metadata = z.object({ 'io.modelcontextprotocol/serverInfo': serverInfo });
const capabilities = z.object({ tools: jsonFields });
const versions = z.array(label);
const supportedVersions = versions.min(1);
const description = z.object({
  ...cache,
  supportedVersions: supportedVersions.max(maxVersions),
  capabilities: capabilities.catchall(messageJsonSchema),
  _meta: metadata.catchall(messageJsonSchema),
});

/** Require tool support and a server identity while retaining extra server fields. */
export const discovery = description.catchall(messageJsonSchema);

const definitions = z.array(messageJsonSchema);
const cursor = nonEmpty.max(maxCursorLength);
const request = z.strictObject({
  method: z.enum(Object.values(InventoryMethod)),
  cursor: cursor.optional(),
});

/** A server description has no pages. Only a tools list can use a cursor. */
function cursorMatchesMethod(value: z.infer<typeof request>): boolean
{
  return value.method === InventoryMethod.List || value.cursor === undefined;
}

/** Accept only the read operations available to a temporary installation identity. */
export const discoveryRequestSchema = request.refine(cursorMatchesMethod);

const list = z.object({
  ...cache,
  tools: definitions.max(maxPageSize),
  nextCursor: cursor.optional(),
});

/** Accept a bounded page and check each definition separately. */
export const page = list.catchall(messageJsonSchema);

const unsafeNames = new Set(['constructor', '__proto__']);

/** Prevent a tool name from replacing a built-in property on a JavaScript object. */
function _safeName(name: string)
{
  return !unsafeNames.has(name);
}

/** The caller supplies one object of named arguments. */
function _acceptsObject(schema: Record<string, z.core.util.JSONType>)
{
  return schema['type'] === InputKind.Object;
}

const nameFormat = text.regex(/^[a-zA-Z0-9_.-]{1,128}$/u);

/** Reuse the same rule to decide whether to name a rejected tool. */
const toolName = nameFormat.refine(_safeName);

/** Keep a refused tool's name only when it meets the same rules as an accepted name. */
export const rejectedIdentity = z.object({ name: toolName });

/** Accept optional MCP metadata prefixes and their local names. */
const metaKey = text.regex(/^(?:[A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\/)?(?:[A-Za-z0-9](?:[A-Za-z0-9_.-]*[A-Za-z0-9])?)?$/u);

/** Read the server's hints without treating them as permissions. */
const hints = z.object({
  title: text.optional(),
  readOnlyHint: flag.optional(),
  destructiveHint: flag.optional(),
  idempotentHint: flag.optional(),
  openWorldHint: flag.optional(),
});
const annotations = hints.catchall(messageJsonSchema);

/** A server may suggest which display background suits an icon. */
const IconTheme = {
  /** Show the icon against a light background. */
  Light: 'light',
  /** Show the icon against a dark background. */
  Dark: 'dark',
} as const;

const theme = z.enum(Object.values(IconTheme));
const iconSource = text.regex(/^[^\s\p{Cc}]+$/u);
const iconSizes = z.array(text);

/** Check each icon's address and display details without fetching it. */
const icon = z.object({
  src: iconSource.pipe(z.url()),
  mimeType: text.optional(),
  sizes: iconSizes.optional(),
  theme: theme.optional(),
});
const icons = z.array(icon.catchall(messageJsonSchema));
const toolMetadata = z.record(metaKey, messageJsonSchema);
const toolDescription = text.max(maxDescriptionLength);

/** Leave JSON Schema validation to the compiler for the requested draft. */
const declaration = z.object({
  name: toolName,
  title: text.optional(),
  inputSchema: jsonFields.refine(_acceptsObject),
  outputSchema: jsonFields.optional(),
  description: toolDescription.optional(),
  annotations: annotations.optional(),
  icons: icons.optional(),
  _meta: toolMetadata.optional(),
});

/** Keep optional fields in the definition that the admin will review. */
export const tool = declaration.catchall(messageJsonSchema);
