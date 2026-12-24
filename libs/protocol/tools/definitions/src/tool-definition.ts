/**
 * @file Check a saved tool definition before Web compares catalogue revisions.
 * Preserve the full JSON so the reviewer can inspect fields outside the summary.
 */

import { z } from 'zod';

// A JSON Schema field may itself be an object or a boolean accepting or refusing all values.
const savedValue = z.json();
const schemaObject = z.record(z.string(), savedValue);
const fieldForms = [z.boolean(), schemaObject] as const;
const fieldSchema = z.union(fieldForms);
const inputFields = {
  properties: z.record(z.string(), fieldSchema).optional(),
};

const definitionFields = {
  name: z.string(),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.object(inputFields).catchall(savedValue),
  outputSchema: schemaObject.optional(),
  annotations: schemaObject.optional(),
  metadata: savedValue.optional(),
  _meta: savedValue.optional(),
};

/** Require a tool name and input schema whose named fields are boolean or object schemas. */
export const toolReviewDefinitionSchema = z.object(definitionFields).catchall(savedValue);
