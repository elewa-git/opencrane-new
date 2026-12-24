/** @file Check the JSON the demo sends before a test uses any response fields. */

import { z } from 'zod';

const id = z.union([z.int(), z.string()]);
const envelope = { id, jsonrpc: z.literal('2.0') };
const publicList = {
  resultType: z.literal('complete'),
  ttlMs: z.literal(300_000),
  cacheScope: z.literal('public'),
};
const serverInfo = z.strictObject({ name: z.string(), version: z.string() });
const discovery = z.strictObject({
  ...publicList,
  supportedVersions: z.array(z.string()),
  capabilities: z.record(z.string(), z.json()),
  serverInfo,
  _meta: z.strictObject({ 'io.modelcontextprotocol/serverInfo': serverInfo }),
});
const catalogue = z.strictObject({
  ...publicList,
  tools: z.array(z.record(z.string(), z.json())),
});

/** Pass the complete definitions on to the production inventory parser for review. */
export const inventoryReply = z.strictObject({
  ...envelope,
  result: z.union([discovery, catalogue]),
});

const quote = z.strictObject({
  quoteId: z.literal('DEMO-001'),
  amountCents: z.literal(12_500),
  slot: z.enum(['morning', 'afternoon']),
  effectCount: z.int().nonnegative(),
});
const content = z.tuple([z.strictObject({ type: z.literal('text'), text: z.string() })]);

/** In the public mode the response names no account. */
export const quoteReply = z.strictObject({
  ...envelope,
  result: z.strictObject({ isError: z.literal(false), content, structuredContent: quote }),
});

/** A refused request exposes no supplied fields other than a valid id. */
export const refusalReply = z.strictObject({
  ...envelope,
  id: id.nullable(),
  error: z.strictObject({
    code: z.union([z.literal(-32600), z.literal(-32602)]),
    message: z.enum(['invalid_request', 'revision_mismatch']),
  }),
});

const identity = z.strictObject({ subject: z.string(), actedAs: z.string() });
const accountQuote = quote.extend({ actedAs: z.string() });
const permitted = z.strictObject({
  isError: z.literal(false),
  content,
  structuredContent: z.union([identity, accountQuote]),
});
const denied = z.strictObject({
  isError: z.literal(true),
  content,
  structuredContent: z.strictObject({ reason: z.literal('not_permitted'), actedAs: z.string() }),
});

/** Distinguish refusal of a key or request from a recognised account without permission. */
export const accountReply = z.union([
  refusalReply,
  z.strictObject({ ...envelope, result: z.discriminatedUnion('isError', [permitted, denied]) }),
]);
