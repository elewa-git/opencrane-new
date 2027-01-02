/**
 * @file Compare saved tool catalogues for the administrator's review in Web.
 * Show changes to inputs, outputs and access. Pause review when either catalogue
 * lacks a complete definition for a tool it lists.
 */

import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import { toolReviewDefinitionSchema } from '@opencrane/protocol-tools-definitions';
import type {
  ToolReviewDefinition as Definition, ToolReviewField, ToolReviewInput,
} from '@opencrane/protocol-tools-definitions/types';

import type { ToolPolicyMode } from '../policy/tool-policy.types';
import { sameToolValue } from './tool-review-value';
import {
  ToolChangeKind, type SavedTool, type ToolChangeRow, type ToolComparison,
} from './tool-changes.types';
import { hasName, modeWords, ToolMode } from '../policy/tool-policy-choices';

/** Limit each summary to ten changed inputs. The full definitions remain available below it. */
const visibleFieldLimit = 10;
const descriptionLength = 300;
const titleLength = 120;
const savedValueLength = 200;
const inputNameLength = 100;
const fieldSummaryLength = 180;
const missingValue = 'Not saved';
const fieldTypeKey = 'type';

/** Summarise the comparison or explain why review has to wait. */
export function toolChangeSummary(comparison: ToolComparison | null): string
{
  if (!comparison) {
    return 'A complete comparison is unavailable. Review is paused.';
  }
  const counts = comparison.counts;
  return `Found ${counts.added} added, ${counts.removed} removed and ${counts.changed} changed`;
}

/** Compare the two saved catalogues before reporting a tool change. */
export function hasRecordedToolChanges(policy: ToolPolicy | undefined): boolean
{
  const before = policy?.previousCatalogue;
  const after = policy?.catalogue;
  if (!before || !after) {
    return false;
  }
  return before.schemaDigest !== after.schemaDigest;
}

/** Build review rows only when the saved definitions support a comparison. */
export function compareToolCatalogues(policy: ToolPolicy, initial?: boolean): ToolComparison | null
{
  const before = previousCatalogue(policy, initial);
  const after = policy.catalogue;
  // Treat equal digests as a restart capture of the same list, not a new comparison.
  if (!before?.tools || !after?.tools || before.schemaDigest === after.schemaDigest)
    return null;

  const oldTools = new Map<string, SavedTool>();
  const currentTools = new Map<string, SavedTool>();
  for (const tool of before.tools)
    oldTools.set(tool.name, tool);
  for (const tool of after.tools)
    currentTools.set(tool.name, tool);

  const names = new Set([...oldTools.keys(), ...currentTools.keys()]);
  const rows: ToolChangeRow[] = [];
  const counts = { added: 0, removed: 0, changed: 0 };
  let reviewable = true;
  for (const name of names) {
    const oldTool = oldTools.get(name);
    const currentTool = currentTools.get(name);
    const row = compareTool(name, oldTool, currentTool, policy);
    rows.push(row);
    if (!hasCompleteDefinitions(row, oldTool, currentTool))
      reviewable = false;
    if (row.kind === ToolChangeKind.Added)
      counts.added += 1;
    if (row.kind === ToolChangeKind.Removed)
      counts.removed += 1;
    if (row.kind === ToolChangeKind.SchemaChanged || row.kind === ToolChangeKind.DetailsChanged)
      counts.changed += 1;
  }
  return { rows, counts, reviewable: reviewable && rows.length > 0 };
}

/** Compare a first installation against an empty list of tools. */
function previousCatalogue(policy: ToolPolicy, initial: boolean | undefined)
{
  if (initial && policy.catalogue) {
    return { ...policy.catalogue, schemaDigest: '', tools: [] };
  }
  return policy.previousCatalogue;
}

/** Require the full definition on each side where the tool exists. */
function hasCompleteDefinitions(
  row: ToolChangeRow, oldTool: SavedTool | undefined, currentTool: SavedTool | undefined,
): boolean
{
  if (oldTool && row.fullBefore === null)
    return false;
  if (currentTool && row.fullAfter === null)
    return false;
  return true;
}

/** Classify changes to a single tool and keep both definitions for inspection. */
function compareTool(
  name: string, oldTool: SavedTool | undefined, currentTool: SavedTool | undefined,
  policy: ToolPolicy,
): ToolChangeRow
{
  const beforeDefinition = readDefinition(oldTool?.definition, name);
  const afterDefinition = readDefinition(currentTool?.definition, name);
  let kind: ToolChangeRow['kind'];
  const fields: string[] = [];
  if (!oldTool)
    kind = ToolChangeKind.Added;
  else if (!currentTool)
    kind = ToolChangeKind.Removed;
  else if (oldTool.revision === currentTool.revision)
    kind = ToolChangeKind.Unchanged;
  else if (schemasDiffer(beforeDefinition, afterDefinition))
  {
    kind = ToolChangeKind.SchemaChanged;
    fields.push(...inputFieldChanges(beforeDefinition?.inputSchema, afterDefinition?.inputSchema));
    if (!sameToolValue(beforeDefinition?.outputSchema, afterDefinition?.outputSchema))
      fields.push('Output schema changed');
  }
  else
    kind = ToolChangeKind.DetailsChanged;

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
function fullDefinition(tool: SavedTool | undefined, definition: Definition | null): string | null
{
  if (!tool?.definition || !definition)
    return null;
  return JSON.stringify(definition, null, 2);
}

/** Identify changes outside the tool’s input fields. */
function detailChanges(before: Definition | null, after: Definition | null): string[]
{
  if (!before || !after)
    return [];
  const changes: string[] = [];
  if (before.title !== after.title)
    changes.push('Title changed');
  if (before.description !== after.description)
    changes.push('Description changed');
  if (!sameToolValue(before.annotations, after.annotations)) {
    changes.push('Annotations changed');
  }
  if (!sameToolValue(before.metadata, after.metadata) ||
      !sameToolValue(before._meta, after._meta)) {
    changes.push('Metadata changed');
  }
  return changes;
}

/** Reject a saved value that cannot be read as a tool definition. */
function readDefinition(value: string | undefined, name: string): Definition | null
{
  if (!value)
    return null;
  try
  {
    const definition = toolReviewDefinitionSchema.safeParse(JSON.parse(value));
    if (!definition.success || definition.data.name !== name)
      return null;
    return definition.data;
  }
  catch (error)
  {
    if (!(error instanceof SyntaxError))
      throw error;
    // A malformed saved definition must leave the review unavailable.
    return null;
  }
}

/** Check whether the saved input or output contract has changed. */
function schemasDiffer(before: Definition | null, after: Definition | null): boolean
{
  if (!before || !after)
    return false;
  return !sameToolValue(before.inputSchema, after.inputSchema) ||
    !sameToolValue(before.outputSchema, after.outputSchema);
}

/** Describe added, removed and changed fields within the display limits. */
function inputFieldChanges(
  before: ToolReviewInput | undefined, after: ToolReviewInput | undefined,
): string[]
{
  const oldFields = topLevelFields(before?.properties);
  const currentFields = topLevelFields(after?.properties);
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [name, schema] of currentFields) {
    if (!oldFields.has(name))
      added.push(name);
    else if (!sameToolValue(schema, oldFields.get(name)))
      changed.push(name);
  }
  for (const name of oldFields.keys())
  {
    if (!currentFields.has(name))
      removed.push(name);
  }
  const all = [...added, ...removed, ...changed];
  const visible = new Set(all.slice(0, visibleFieldLimit));
  const result: string[] = [];
  /** Keep the changes for the fields shown in the comparison. */
  function isVisible(name: string): boolean
  {
    return visible.has(name);
  }
  const shownAdded = added.filter(isVisible);
  const shownRemoved = removed.filter(isVisible);
  const shownChanged = changed.filter(isVisible);
  if (shownAdded.length)
    result.push(`Input fields added: ${shownAdded.join(', ')}`);
  if (shownRemoved.length)
    result.push(`Input fields removed: ${shownRemoved.join(', ')}`);
  if (shownChanged.length)
    result.push(`Input fields changed: ${shownChanged.join(', ')}`);
  if (all.length > visibleFieldLimit)
    result.push(`and ${all.length - visibleFieldLimit} more`);
  if (result.length === 0)
    result.push('Input schema changed');
  return result;
}

/** Preserve the field type established by the saved definition validator. */
function topLevelFields<T>(properties: Record<string, T> | undefined): Map<string, T>
{
  if (!properties)
    return new Map<string, T>();
  const entries = Object.entries<T>(properties);
  return new Map<string, T>(entries);
}

/** Build a bounded summary beside the complete tool definition. */
function detailText(
  tool: SavedTool | undefined, definition: Definition | null, other: Definition | null,
): string
{
  if (!tool)
    return 'Not present';
  if (!definition)
    return 'Details not saved';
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
function descriptionText(definition: Definition): string
{
  if (typeof definition.description !== 'string')
    return 'No description saved';
  return definition.description.slice(0, descriptionLength);
}

/** Include a title when either version supplied one. */
function appendTitle(lines: string[], definition: Definition, other: Definition | null): void
{
  if (typeof definition.title !== 'string' && typeof other?.title !== 'string')
    return;
  lines.push(`Title: ${definition.title?.slice(0, titleLength) ?? missingValue}`);
}

/** Include the output definition only when the versions differ. */
function appendOutputSchema(
  lines: string[], schema: Definition['outputSchema'], otherSchema: Definition['outputSchema'],
): void
{
  if (sameToolValue(schema, otherSchema))
    return;
  appendSavedValue(lines, 'Output schema', schema, otherSchema);
}

/** Show a saved value or indicate its absence beside the other version. */
function appendSavedValue(
  lines: string[], label: string, value: Definition['metadata'], otherValue: Definition['metadata'],
): void
{
  if (value === undefined && otherValue === undefined)
    return;
  if (value === undefined) {
    lines.push(`${label}: ${missingValue}`);
    return;
  }
  const text = JSON.stringify(value);
  if (text)
    lines.push(`${label}: ${text.slice(0, savedValueLength)}`);
}

/** Keep both summaries focused on the same input fields. */
function appendInputFields(
  lines: string[], schema: ToolReviewInput, otherSchema: ToolReviewInput | undefined,
): void
{
  const fields = topLevelFields(schema?.properties);
  const otherFields = topLevelFields(otherSchema?.properties);
  let shown = 0;
  for (const [name, value] of fields) {
    if (otherFields.has(name) && sameToolValue(value, otherFields.get(name))) {
      continue;
    }
    if (shown === visibleFieldLimit) {
      lines.push('More input fields changed');
      break;
    }
    const detail = fieldText(value);
    lines.push(`Input ${name.slice(0, inputNameLength)}: ${detail}`);
    shown += 1;
  }
  if (shown === 0 && !sameToolValue(schema, otherSchema)) {
    appendSavedValue(lines, 'Input schema', schema, otherSchema);
  }
}

/** Describe one field without letting a long definition dominate the summary. */
function fieldText(value: ToolReviewField): string
{
  if (typeof value === 'boolean')
    return String(value);

  const parts: string[] = [];
  const fieldType = value[fieldTypeKey];
  if (typeof fieldType === 'string')
    parts.push(fieldType);

  const entries = Object.entries(value);
  for (const [key, entry] of entries)
  {
    if (key === fieldTypeKey)
      continue;
    parts.push(`${key}: ${JSON.stringify(entry)}`);
  }
  const summary = parts.join('; ');
  return summary.slice(0, fieldSummaryLength);
}

/** Explain the effect on access for a removed, saved or unreviewed tool. */
function accessText(name: string, kind: ToolChangeRow['kind'], policy: ToolPolicy): string
{
  if (kind === ToolChangeKind.Removed)
    return ToolChangeKind.Removed;
  const match = hasName(name);
  const saved = policy.tools.find(match);
  if (!saved?.reviewed)
    return unreviewedAccess(saved?.mode, kind);
  return modeWords(saved.mode);
}

/** Distinguish a newly blocked tool from a previous choice awaiting review. */
function unreviewedAccess(
  mode: ToolPolicyMode | undefined,
  kind: ToolChangeRow['kind'],
): string
{
  if (kind === ToolChangeKind.Added)
    return 'Block (new)';
  if (mode === ToolMode.ask)
    return 'Ask (saved choice; paused)';
  if (mode === ToolMode.allow)
    return 'Allow (saved choice; paused)';
  return 'Block until reviewed';
}

/** Show the starting rule for the named tool in the saved policy. */
export function initialToolMode(policy: ToolPolicy | undefined, name: string): string
{
  const match = hasName(name);
  const saved = policy?.tools.find(match);
  return modeWords(saved?.mode ?? ToolMode.block);
}
