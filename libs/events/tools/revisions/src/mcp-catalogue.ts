/** @file Check saved MCP tool definitions and the revision a server promises to enforce. */
import { losslessJson } from '@opencrane/events-json';
import type { JsonValue } from '@opencrane/events-json/types';
import type { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';

type Catalogue = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;
type Tool = NonNullable<Catalogue['tools']>[number];
type ToolRevision = Pick<Tool, 'name' | 'revision'>;
type ReviewEvidence = Pick<Tool, 'costCents' | 'review'>;

const definitionMismatch = 'Tool definition mismatch';
/** Require an object as the top level of an MCP input schema. */
const requiredInputShape = 'object';
const expectedRevision = 'io.opencrane/expectedRevision';

/** Hash tool names and revisions in a consistent order, regardless of discovery order. */
export function catalogueDigest(tools: ToolRevision[]): string
{
  const revisions = tools.map(toolRevision);
  revisions.sort(compareNames);
  const encoded = JSON.stringify(revisions);
  const parsed = losslessJson(encoded);
  return parsed.digest;
}

/** Keep the name and revision used to identify a tool in the catalogue. */
function toolRevision(tool: ToolRevision)
{
  return { name: tool.name, revision: tool.revision };
}

/** Use the same name order on every host, regardless of its language settings. */
function compareNames(first: ToolRevision, second: ToolRevision): number
{
  if (first.name < second.name) {
    return -1;
  }
  if (first.name > second.name) {
    return 1;
  }
  return 0;
}

/** Reject incomplete or changed tool lists before saving or reusing a review. */
export function validateMcpCatalogue(catalogue: Catalogue): void
{
  const tools = catalogue.tools;
  if (!tools || catalogue.toolCount !== tools.length) {
    throw new Error('Incomplete tool catalogue');
  }
  const names = new Set<string>();
  const revisions: ToolRevision[] = [];
  for (const tool of tools) {
    if (names.has(tool.name)) {
      throw new Error('Duplicate tool names');
    }
    names.add(tool.name);
    const revision = checkedToolRevision(tool);
    const checked = { name: tool.name, revision };
    revisions.push(checked);
  }
  // Derive the digest from saved definitions before keeping any previous review.
  if (catalogueDigest(revisions) !== catalogue.schemaDigest) {
    throw new Error('Tool catalogue digest mismatch');
  }
}

/** Require each saved definition to match the tool, its hints and its revision. */
function checkedToolRevision(tool: Tool): string
{
  if (tool.definition === undefined) {
    throw new Error('Missing saved tool definition');
  }
  const parsed = losslessJson(tool.definition);
  const definition = objectFields(parsed);
  const inputSchema = definition.get('inputSchema');
  if (definition.get('name')?.value !== tool.name || !inputSchema) {
    throw new Error(definitionMismatch);
  }
  const inputFields = objectFields(inputSchema);
  if (inputFields.get('type')?.value !== requiredInputShape) {
    throw new Error(definitionMismatch);
  }
  const outputSchema = definition.get('outputSchema');
  if (outputSchema) {
    objectFields(outputSchema);
  }
  const annotationValue = definition.get('annotations');
  let annotations = new Map<string, JsonValue>();
  if (annotationValue) {
    annotations = objectFields(annotationValue);
  }
  const readOnly = annotations.get('readOnlyHint')?.value === true;
  const destructive = annotations.get('destructiveHint')?.value === true;
  if (readOnly !== (tool.readOnly === true) || destructive !== (tool.destructive === true)) {
    throw new Error('Tool annotations mismatch');
  }
  if (parsed.digest !== tool.revision) {
    throw new Error('Tool revision mismatch');
  }
  return parsed.digest;
}

/** Require a JSON object before looking up a schema or a tool annotation. */
function objectFields(value: JsonValue): Map<string, JsonValue>
{
  if (!(value.value instanceof Map)) {
    throw new Error('Expected a tool definition object');
  }
  return value.value;
}

/** Bind a review to both the cost in cents and the evidence supplied to the reviewer. */
export function toolReviewDigest(tool: ReviewEvidence): string
{
  const evidence = { costCents: tool.costCents ?? null, review: tool.review ?? null };
  const encoded = JSON.stringify(evidence);
  const checked = losslessJson(encoded);
  return checked.digest;
}

/** Read the exact revision requirement declared by the remote server. */
export function revisionContract(discovery: string | undefined): string | undefined
{
  if (discovery === undefined) {
    return undefined;
  }
  const parsed = losslessJson(discovery);
  const capabilities = objectField(parsed, 'capabilities');
  const experimental = objectField(capabilities, 'experimental');
  const contract = objectField(experimental, expectedRevision);
  return contract?.canonical;
}

/** Read a nested field without changing its original JSON representation. */
function objectField(value: JsonValue | undefined, name: string): JsonValue | undefined
{
  if (value?.value instanceof Map) {
    return value.value.get(name);
  }
  return undefined;
}
