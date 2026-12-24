/**
 * @file Check a saved tool definition before Web compares catalogue revisions.
 * Preserve the full JSON so the reviewer can inspect fields outside the summary.
 */

import { z } from 'zod';

// A JSON Schema field may itself be an object or a boolean accepting or refusing all values.
const savedValue = z.json();
const text = z.string();
const schemaObject = z.record(text, savedValue);
const fieldForms = [z.boolean(), schemaObject] as const;
const fieldSchema = z.union(fieldForms);
const namedFields = z.record(text, fieldSchema);
const inputFields = z.object({ properties: namedFields.optional() });

const definitionFields = z.object({
  name: text,
  title: text.optional(),
  description: text.optional(),
  inputSchema: inputFields.catchall(savedValue),
  outputSchema: schemaObject.optional(),
  annotations: schemaObject.optional(),
  metadata: savedValue.optional(),
  _meta: savedValue.optional(),
});

/** Require a tool name and input schema whose named fields are boolean or object schemas. */
export const toolReviewDefinitionSchema = definitionFields.catchall(savedValue);
