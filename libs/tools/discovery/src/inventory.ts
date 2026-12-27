/** @file Check the exact tool definitions and keep refused declarations out of review. */
import { Ajv } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { z } from 'zod';

import { losslessJson } from '@opencrane/events-json';
import { JsonKind, type JsonValue } from '@opencrane/events-json/types';

import * as inventory from './inventory.types.ts';
import * as checks from './inventory.validator.ts';

/** Look up the same declaration in the parsed metadata and the original JSON. */
const costField = 'io.opencrane/costCents';

/** Only this metadata field supplies the review details shown to a member. */
const reviewField = 'io.opencrane/review';

/** Read the original definitions before ordinary parsing can round a declared cost. */
export function _originalDefinitions(raw: string)
{
  const parsed = losslessJson(raw);
  const definitions = parsed.value instanceof Map ? parsed.value.get('tools')?.value : undefined;
  if (!Array.isArray(definitions))
    throw new Error(inventory.InventoryFailure.Protocol);

  return definitions;
}

/** Keep refused definitions separate and include only names that passed validation. */
export function _validateTool(raw: z.core.util.JSONType, original: JsonValue)
{
  const checked = checks.tool.safeParse(raw);
  if (!checked.success)
  {
    const reason = _declarationRejection(checked.error);
    const name = checks.rejectedIdentity.safeParse(raw);
    const rejection = name.success ? { name: name.data.name, reason } : { reason };
    return { success: false as const, rejection };
  }

  const reason = _schemaRejection(checked.data);
  if (reason)
    return { success: false as const, rejection: { name: checked.data.name, reason } };

  const declarations = _declaredEvidence(original, checked.data._meta);
  if (typeof declarations === 'string')
    return { success: false as const, rejection: { name: checked.data.name, reason: declarations } };

  return { success: true as const, definition: checked.data, declarations };
}

/** Accept only supported cost and review declarations from the server. */
function _declaredEvidence(
  original: JsonValue,
  metadata: Record<string, z.core.util.JSONType> = {},
)
{
  const declarations: inventory.ToolDeclarations = {};
  if (Object.hasOwn(metadata, costField))
  {
    const cost = checks.costDeclaration.safeParse(metadata[costField]);
    if (!cost.success || !_declaresExactZero(original))
      return inventory.ToolRefusal.Cost;

    declarations.costCents = cost.data;
  }

  if (Object.hasOwn(metadata, reviewField))
  {
    const review = checks.reviewDeclaration.safeParse(metadata[reviewField]);
    if (!review.success)
      return inventory.ToolRefusal.Review;

    declarations.review = review.data;
  }

  return declarations;
}

/** Refuse nonzero amounts that ordinary JSON parsing rounds down to zero. */
function _declaresExactZero(original: JsonValue): boolean
{
  const metadata = original.value instanceof Map ? original.value.get('_meta') : undefined;
  const fields = metadata?.value;
  const cost = fields instanceof Map ? fields.get(costField) : undefined;
  return cost?.kind === JsonKind.Number && /^-?0(?:\.0+)?(?:[eE][+-]?\d+)?$/u.test(cost.canonical);
}

/** Use the published order when both supplied schemas are malformed. */
const schemaFields = [
  ['inputSchema', inventory.ToolRefusal.Input],
  ['outputSchema', inventory.ToolRefusal.Output],
] as const;

const draftSevenUri = 'http://json-schema.org/draft-07/schema#';

/** Report the first invalid field without copying the server's value into an event. */
const fieldRefusals = new Map<string, inventory.ToolRefusal>([
  ['name', inventory.ToolRefusal.Name],
  ['title', inventory.ToolRefusal.Title],
  ['description', inventory.ToolRefusal.Description],
  ['annotations', inventory.ToolRefusal.Annotations],
  ['icons', inventory.ToolRefusal.Icons],
  ['_meta', inventory.ToolRefusal.Metadata],
  ...schemaFields,
]);

/** A malformed definition may have no field name to report. */
function _declarationRejection(error: z.ZodError<z.infer<typeof checks.tool>>)
{
  const field = String(error.issues[0]?.path[0]);
  return fieldRefusals.get(field) ?? inventory.ToolRefusal.Declaration;
}

/** Check the declared schemas before allowing a tool into the catalogue. */
function _schemaRejection(definition: z.infer<typeof checks.tool>)
{
  for (const [field, refusal] of schemaFields)
  {
    const candidate = definition[field];
    if (!candidate)
      continue;

    const options = { strict: false, validateFormats: false, logger: false as const };
    const draftSeven = candidate['$schema'] === draftSevenUri;
    const validator = draftSeven ? new Ajv(options) : new Ajv2020(options);
    try
    {
      validator.compile(candidate);
    }
    catch
    {
      return refusal;
    }
  }

  return _headerRejection(definition.inputSchema);
}

const namedProperties = 'properties';

/** These JSON Schema keywords map names to nested schemas. */
const schemaMaps = new Set([
  namedProperties, 'patternProperties', '$defs', 'definitions', 'dependentSchemas', 'dependencies',
]);

/** These keywords contain a schema or a list of schemas, never a property name. */
const schemaNodes = new Set([
  'items', 'prefixItems', 'additionalItems', 'contains', 'unevaluatedItems',
  'additionalProperties', 'unevaluatedProperties', 'propertyNames', 'allOf', 'anyOf', 'oneOf',
  'not', 'if', 'then', 'else', 'contentSchema',
]);

/** Check nested inputs in order, stopping at the first unsafe or ambiguous header. */
function _headerRejection(
  schema: z.core.util.JSONType,
  headers = new Set<string>(),
  reachable?: boolean,
): inventory.ToolRefusal | undefined
{
  if (!_isObject(schema))
    return;

  const rejection = _headerAnnotationRejection(schema, headers, reachable === true);
  if (rejection)
    return rejection;

  for (const [keyword, value] of Object.entries(schema))
  {
    const children = _nestedSchemas(keyword, value);
    const isProperty = keyword === namedProperties && reachable !== false;
    for (const child of children)
    {
      const reason = _headerRejection(child, headers, isProperty);
      if (reason)
        return reason;
    }
  }

  return undefined;
}

/** Skip instance data such as examples and default values. */
function _nestedSchemas(keyword: string, value: z.core.util.JSONType): z.core.util.JSONType[]
{
  if (schemaMaps.has(keyword) && value && typeof value === 'object')
    return Object.values(value);

  if (schemaNodes.has(keyword))
    return Array.isArray(value) ? value : [value];

  return [];
}

/** Visit only schema objects when checking their annotations. */
function _isObject(value: z.core.util.JSONType): value is Record<string, z.core.util.JSONType>
{
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Allow only values that the tool protocol can represent as a header. */
function _supportedHeaderType(type: z.core.util.JSONType | undefined)
{
  return type === inventory.InputKind.String ||
    type === inventory.InputKind.Integer ||
    type === inventory.InputKind.Boolean;
}

/** Require each header to have one reachable source with a supported scalar type. */
function _headerAnnotationRejection(
  node: Record<string, z.core.util.JSONType>,
  headers: Set<string>,
  reachable: boolean,
)
{
  const header = node['x-mcp-header'];
  if (header === undefined)
    return;

  if (typeof header !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u.test(header))
    return inventory.ToolRefusal.HeaderName;

  if (!reachable)
    return inventory.ToolRefusal.HeaderPath;

  const declared = node['type'];
  const types = Array.isArray(declared) ? declared : [declared];
  if (!types.every(_supportedHeaderType))
    return inventory.ToolRefusal.HeaderValue;

  const name = header.toLowerCase();
  if (headers.has(name))
    return inventory.ToolRefusal.DuplicateHeader;

  headers.add(name);
  return undefined;
}
