/** @file Describe the public demo catalogue and keep one synthetic quote per server. */

import { z } from 'zod';

import { losslessJson } from '@opencrane/events/lossless-json';
import { catalogueDigest } from '@opencrane/events/mcp-catalogue';

import { DemoFailure, type RevisionHeader, type ToolArguments } from './demo.types.ts';

/** Advertise the same version that the HTTP listener accepts. */
export const protocolVersion = '2026-07-28';

const catalogueLifetimeMs = 300_000;
const cacheScope = 'public';
const resultType = 'complete';
const quoteReference = 'DEMO-001';
const quoteId = z.literal(quoteReference);
const amountCents = z.literal(12_500);
const deliverySlots = {
  Morning: 'morning',
  Afternoon: 'afternoon',
} as const;
const slot = z.enum(deliverySlots);

/** Only the synthetic quote can be read. */
export const readArguments = z.strictObject({ quoteId });

/** Require a valid slot as well as the synthetic quote identifier. */
export const changeArguments = z.strictObject({ quoteId, slot });

const output = z.strictObject({
  quoteId,
  slot,
  amountCents,
  effectCount: z.int().nonnegative(),
});

const readTool = {
  name: 'read_fixture_quote',
  description: 'Read a synthetic demo quote. No supplier is contacted.',
  inputSchema: z.toJSONSchema(readArguments),
  outputSchema: z.toJSONSchema(output),
  annotations: {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  },
  _meta: {
    'io.opencrane/costCents': 0,
    'io.opencrane/review': {
      action: 'Read demo quote',
      consequence: 'Read the synthetic quote without changing it.',
      targetArgument: 'quoteId',
      fields: ['quoteId'],
      stepUp: false,
    },
  },
};
const changeTool = {
  name: 'change_delivery_slot',
  description: 'Change only the synthetic demo delivery slot.',
  inputSchema: z.toJSONSchema(changeArguments),
  outputSchema: z.toJSONSchema(output),
  annotations: {
    readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false,
  },
  _meta: {
    'io.opencrane/costCents': 0,
    'io.opencrane/review': {
      action: 'Change demo delivery slot',
      consequence: 'Replace the slot in this demo process. No real delivery changes.',
      targetArgument: 'quoteId',
      fields: ['quoteId', 'slot'],
      stepUp: false,
    },
  },
};
const tools = [readTool, changeTool];
const serverInfo = { name: 'OpenCrane demo', version: '0.1.0' };

/** Advertise the protocol and revision checks supported in both modes. */
export const discovery = {
  resultType,
  supportedVersions: [protocolVersion],
  capabilities: { tools: {}, experimental: { 'io.opencrane/expectedRevision': {} } },
  serverInfo,
  _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
  ttlMs: catalogueLifetimeMs,
  cacheScope,
};

/** List the two public tools a caller can review without supplying a key. */
export const catalogue = { resultType, tools, ttlMs: catalogueLifetimeMs, cacheScope };

/** Identify every tool by the complete definition the caller reviews. */
function toolRevision(tool: { name: string })
{
  const encoded = JSON.stringify(tool);
  return { name: tool.name, revision: losslessJson(encoded).digest };
}

/** Include the account fields and identity tool only when the listener advertises them. */
export function revisionOf(definitions: readonly { name: string }[])
{
  const revisions = definitions.map(toolRevision);
  return catalogueDigest(revisions);
}

/** Check the synthetic fixture against the same tool definitions in both modes. */
export const publicRevision = revisionOf(tools);

/** Reject a missing or stale revision before checking who may change the slot. */
export function checkRevision(expected: RevisionHeader, current: string)
{
  if (expected !== current)
    throw new Error(DemoFailure.Revision);
}

/** Validate the named tool before applying a change or returning a permission refusal. */
export function requestedSlot(name: string, args: ToolArguments): z.infer<typeof slot> | undefined
{
  if (name === readTool.name)
  {
    readArguments.parse(args);
    return;
  }
  if (name === changeTool.name)
  {
    const change = changeArguments.parse(args);
    return change.slot;
  }
  throw new Error(DemoFailure.Request);
}

/** Bind reads and changes to one quote and one fixed catalogue for this listener. */
export function createFixture()
{
  let deliverySlot: z.infer<typeof slot> = deliverySlots.Morning;
  let effectCount = 0;
  return callTool;

  /** Keep revision checking and the effect synchronous so each accepted change counts once. */
  function callTool(name: string, args: ToolArguments, expected: RevisionHeader)
  {
    checkRevision(expected, publicRevision);
    const nextSlot = requestedSlot(name, args);
    if (nextSlot !== undefined)
    {
      deliverySlot = nextSlot;
      effectCount += 1;
    }
    const structuredContent: z.infer<typeof output> = {
      quoteId: quoteId.value,
      amountCents: amountCents.value,
      slot: deliverySlot,
      effectCount,
    };
    const content = [{ type: 'text', text: JSON.stringify(structuredContent) }];
    return { content, structuredContent, isError: false };
  }
}
