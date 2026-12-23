import type { ToolPolicy } from '@opencrane/protocol';

type Catalogue = NonNullable<ToolPolicy['catalogue']>;
type SavedTool = NonNullable<Catalogue['tools']>[number];

interface ToolChangeRow {
  name: string;
  kind: 'Unchanged' | 'Schema changed' | 'Details changed' | 'Added' | 'Removed';
  before: string;
  after: string;
  access: string;
  fields: string[];
  fullBefore: string | null;
  fullAfter: string | null;
}

export interface ToolComparison {
  rows: ToolChangeRow[];
  counts: { added: number; removed: number; changed: number };
  reviewable: boolean;
}

interface Definition {
  name?: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  outputSchema?: unknown;
  annotations?: unknown;
  metadata?: unknown;
  _meta?: unknown;
}

/** Summarise the comparison or explain why review has to wait. */
export function toolChangeSummary(comparison: ToolComparison | null): string {
  if (!comparison) {
    return 'A complete comparison is unavailable. Review is paused.';
  }
  const counts = comparison.counts;
  return `Found ${counts.added} added, ${counts.removed} removed and ${counts.changed} changed`;
}

/** Compare the two saved catalogues before reporting a tool change. */
export function hasRecordedToolChanges(policy: ToolPolicy | undefined): boolean {
  const before = policy?.previousCatalogue;
  const after = policy?.catalogue;
  if (!before || !after) {
    return false;
  }
  return before.schemaDigest !== after.schemaDigest;
}

/** Build review rows only when the saved definitions support a comparison. */
export function compareToolCatalogues(policy: ToolPolicy, initial?: boolean): ToolComparison | null {
  const before = previousCatalogue(policy, initial);
  const after = policy.catalogue;
  // Treat equal digests as a restart capture of the same list, not a new comparison.
  if (!before?.tools || !after?.tools || before.schemaDigest === after.schemaDigest) return null;

  const oldTools = new Map<string, SavedTool>();
  const currentTools = new Map<string, SavedTool>();
  for (const tool of before.tools) oldTools.set(tool.name, tool);
  for (const tool of after.tools) currentTools.set(tool.name, tool);

  const names = new Set([...oldTools.keys(), ...currentTools.keys()]);
  const rows: ToolChangeRow[] = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  let reviewable = true;
  for (const name of names) {
    const oldTool = oldTools.get(name);
    const currentTool = currentTools.get(name);
    const row = compareTool(name, oldTool, currentTool, policy);
    rows.push(row);
    if (!hasCompleteDefinitions(row, oldTool, currentTool)) reviewable = false;
    if (row.kind === 'Added') counts.added += 1;
    if (row.kind === 'Removed') counts.removed += 1;
    if (row.kind === 'Schema changed' || row.kind === 'Details changed') counts.changed += 1;
  }
  return { rows, counts, reviewable: reviewable && rows.length > 0 };
}

/** Compare a first installation against an empty list of tools. */
function previousCatalogue(policy: ToolPolicy, initial: boolean | undefined) {
  if (initial && policy.catalogue) {
    return { ...policy.catalogue, schemaDigest: '', tools: [] };
  }
  return policy.previousCatalogue;
}

/** Require the full definition on each side where the tool exists. */
function hasCompleteDefinitions(
  row: ToolChangeRow, oldTool: SavedTool | undefined, currentTool: SavedTool | undefined,
): boolean {
  if (oldTool && row.fullBefore === null) return false;
  if (currentTool && row.fullAfter === null) return false;
  return true;
}

/** Classify changes to a single tool and keep both definitions for inspection. */
function compareTool(
  name: string, oldTool: SavedTool | undefined, currentTool: SavedTool | undefined,
  policy: ToolPolicy,
): ToolChangeRow {
  const beforeDefinition = readDefinition(oldTool?.definition, name);
  const afterDefinition = readDefinition(currentTool?.definition, name);
  let kind: ToolChangeRow['kind'];
  const fields: string[] = [];
  if (!oldTool) kind = 'Added';
  else if (!currentTool) kind = 'Removed';
  else if (oldTool.revision === currentTool.revision) kind = 'Unchanged';
  else if (schemasDiffer(beforeDefinition, afterDefinition)) {
    kind = 'Schema changed';
    fields.push(...inputFieldChanges(beforeDefinition?.inputSchema, afterDefinition?.inputSchema));
    if (JSON.stringify(beforeDefinition?.outputSchema) !==
        JSON.stringify(afterDefinition?.outputSchema)) fields.push('Output schema changed');
  } else kind = 'Details changed';

  if (oldTool && currentTool && oldTool.revision !== currentTool.revision) {
    fields.push(...detailChanges(beforeDefinition, afterDefinition));
  }

  return { name, kind,
    before: detailText(oldTool, beforeDefinition, afterDefinition),
    after: detailText(currentTool, afterDefinition, beforeDefinition),
    access: accessText(name, kind, policy), fields,
    fullBefore: fullDefinition(oldTool, beforeDefinition),
    fullAfter: fullDefinition(currentTool, afterDefinition) };
}

/** Format a saved definition for the expandable comparison. */
function fullDefinition(tool: SavedTool | undefined, definition: Definition | null): string | null {
  if (!tool?.definition || !definition) return null;
  return JSON.stringify(definition, null, 2);
}

/** Identify changes outside the tool’s input fields. */
function detailChanges(before: Definition | null, after: Definition | null): string[] {
  if (!before || !after) return [];
  const changes: string[] = [];
  if (before.title !== after.title) changes.push('Title changed');
  if (before.description !== after.description) changes.push('Description changed');
  if (JSON.stringify(before.annotations) !== JSON.stringify(after.annotations)) {
    changes.push('Annotations changed');
  }
  if (JSON.stringify(before.metadata) !== JSON.stringify(after.metadata) ||
      JSON.stringify(before._meta) !== JSON.stringify(after._meta)) {
    changes.push('Metadata changed');
  }
  return changes;
}

/** Reject a saved value that cannot be read as a tool definition. */
function readDefinition(value: string | undefined, name: string): Definition | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const definition: Definition = parsed;
    if (definition.name !== name ||
        typeof definition.inputSchema !== 'object' || definition.inputSchema === null) return null;
    return definition;
  } catch {
    return null;
  }
}

/** Check whether the saved input or output contract has changed. */
function schemasDiffer(before: Definition | null, after: Definition | null): boolean {
  if (!before || !after) return false;
  return JSON.stringify(before.inputSchema) !== JSON.stringify(after.inputSchema) ||
    JSON.stringify(before.outputSchema) !== JSON.stringify(after.outputSchema);
}

/** Describe added, removed and changed fields within the display limits. */
function inputFieldChanges(before: unknown, after: unknown): string[] {
  const oldFields = topLevelFields(before);
  const currentFields = topLevelFields(after);
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [name, schema] of currentFields) {
    if (!oldFields.has(name)) added.push(name);
    else if (JSON.stringify(schema) !== JSON.stringify(oldFields.get(name))) changed.push(name);
  }
  for (const name of oldFields.keys()) if (!currentFields.has(name)) removed.push(name);
  const all = [...added, ...removed, ...changed];
  const visible = new Set(all.slice(0, 10));
  const result: string[] = [];
  /** Keep the changes for the fields shown in the comparison. */
  function isVisible(name: string): boolean { return visible.has(name); }
  const shownAdded = added.filter(isVisible);
  const shownRemoved = removed.filter(isVisible);
  const shownChanged = changed.filter(isVisible);
  if (shownAdded.length) result.push(`Input fields added: ${shownAdded.join(', ')}`);
  if (shownRemoved.length) result.push(`Input fields removed: ${shownRemoved.join(', ')}`);
  if (shownChanged.length) result.push(`Input fields changed: ${shownChanged.join(', ')}`);
  if (all.length > 10) result.push(`and ${all.length - 10} more`);
  if (result.length === 0) result.push('Input schema changed');
  return result;
}

/** Read the named properties at the top of a saved input schema. */
function topLevelFields(schema: unknown): Map<string, unknown> {
  if (typeof schema !== 'object' || schema === null || !('properties' in schema))
    return new Map<string, unknown>();
  const properties = schema.properties;
  if (typeof properties !== 'object' || properties === null || Array.isArray(properties)) {
    return new Map<string, unknown>();
  }
  return new Map<string, unknown>(Object.entries(properties));
}

/** Build a bounded summary beside the complete tool definition. */
function detailText(
  tool: SavedTool | undefined, definition: Definition | null, other: Definition | null,
): string {
  if (!tool) return 'Not present';
  if (!definition) return 'Details not saved';
  const lines = [descriptionText(definition)];
  appendTitle(lines, definition, other);
  appendSavedValue(lines, 'Annotations', definition.annotations, other?.annotations);
  appendSavedValue(lines, 'Metadata', definition.metadata ?? definition._meta,
    other?.metadata ?? other?._meta);
  appendInputFields(lines, definition.inputSchema, other?.inputSchema);
  appendOutputSchema(lines, definition.outputSchema, other?.outputSchema);
  return lines.join('\n');
}

/** Limit the description in the summary and distinguish a missing description. */
function descriptionText(definition: Definition): string {
  if (typeof definition.description !== 'string') return 'No description saved';
  return definition.description.slice(0, 300);
}

/** Include a title when either version supplied one. */
function appendTitle(lines: string[], definition: Definition, other: Definition | null): void {
  if (typeof definition.title !== 'string' && typeof other?.title !== 'string') return;
  lines.push(`Title: ${definition.title?.slice(0, 120) ?? 'Not saved'}`);
}

/** Include the output definition only when the versions differ. */
function appendOutputSchema(lines: string[], schema: unknown, otherSchema: unknown): void {
  if (JSON.stringify(schema) === JSON.stringify(otherSchema)) return;
  appendSavedValue(lines, 'Output schema', schema, otherSchema);
}

/** Show a saved value or indicate its absence beside the other version. */
function appendSavedValue(
  lines: string[], label: string, value: unknown, otherValue: unknown,
): void {
  if (value === undefined && otherValue === undefined) return;
  if (value === undefined) {
    lines.push(`${label}: Not saved`);
    return;
  }
  const text = JSON.stringify(value);
  if (text) lines.push(`${label}: ${text.slice(0, 200)}`);
}

/** Keep both summaries focused on the same input fields. */
function appendInputFields(lines: string[], schema: unknown, otherSchema: unknown): void {
  const fields = topLevelFields(schema);
  const otherFields = topLevelFields(otherSchema);
  let shown = 0;
  for (const [name, value] of fields) {
    if (otherFields.has(name) && JSON.stringify(value) === JSON.stringify(otherFields.get(name))) {
      continue;
    }
    if (shown === 10) {
      lines.push('More input fields changed');
      break;
    }
    const detail = fieldText(value);
    lines.push(`Input ${name.slice(0, 100)}: ${detail}`);
    shown += 1;
  }
  if (shown === 0 && JSON.stringify(schema) !== JSON.stringify(otherSchema)) {
    appendSavedValue(lines, 'Input schema', schema, otherSchema);
  }
}

/** Describe one field without letting a long definition dominate the summary. */
function fieldText(value: unknown): string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return JSON.stringify(value)?.slice(0, 180) ?? 'unknown';
  }
  const parts: string[] = [];
  if ('type' in value && typeof value.type === 'string') parts.push(value.type);
  for (const [key, entry] of Object.entries(value) as [string, unknown][]) {
    if (key === 'type') continue;
    parts.push(`${key}: ${JSON.stringify(entry)}`);
  }
  return parts.join('; ').slice(0, 180);
}

/** Explain the effect on access for a removed, saved or unreviewed tool. */
function accessText(name: string, kind: ToolChangeRow['kind'], policy: ToolPolicy): string {
  if (kind === 'Removed') return 'Removed';
  const saved = policy.tools.find((tool) => tool.name === name);
  if (!saved?.reviewed) return unreviewedAccess(saved?.mode, kind);
  if (saved.mode === 'allow') return 'Allow automatically';
  if (saved.mode === 'ask') return 'Ask';
  return 'Block';
}

/** Distinguish a newly blocked tool from a previous choice awaiting review. */
function unreviewedAccess(mode: string | undefined, kind: ToolChangeRow['kind']): string {
  if (kind === 'Added') return 'Block (new)';
  if (mode === 'ask') return 'Ask (saved choice; paused)';
  if (mode === 'allow') return 'Allow (saved choice; paused)';
  return 'Block until reviewed';
}

/** Show the starting rule for the named tool in the saved policy. */
export function initialToolMode(policy: ToolPolicy | undefined, name: string): string {
  for (const tool of policy?.tools ?? []) {
    if (tool.name !== name) continue;
    if (tool.mode === 'allow') return 'Allow automatically';
    if (tool.mode === 'ask') return 'Ask';
  }
  return 'Block';
}
