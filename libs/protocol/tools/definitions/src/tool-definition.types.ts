/** @file Derive the tool, input and field types Web can use after Protocol checks a definition. */

import type { z } from 'zod';

import type { toolReviewDefinitionSchema } from './tool-definition.ts';

/** A saved tool that can be displayed in full before its permissions are reviewed. */
export type ToolReviewDefinition = z.infer<typeof toolReviewDefinitionSchema>;

/** The input contract whose named properties appear in the review. */
export type ToolReviewInput = ToolReviewDefinition['inputSchema'];

/** A field can accept all values, refuse them all or describe a nested JSON Schema. */
export type ToolReviewField = NonNullable<ToolReviewInput['properties']>[string];
