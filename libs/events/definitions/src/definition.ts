/** @file Let each domain describe a saved change without loading the full event registry. */
import type { z } from 'zod';

import type { EventDefinition } from './definition.types.ts';

// Builds one registry entry. `example` is typed against this call's own
// `dataSchema`, so an example that does not fit its schema is a compile
// error, not only a test failure.
/** Keep the example tied to the data schema supplied by the caller. */
export function event<DataSchema extends z.ZodType>(
  type: string,
  stream: string,
  description: string,
  dataSchema: DataSchema,
  example: z.infer<DataSchema>,
): EventDefinition<DataSchema> {
  return { type, stream, description, dataSchema, example };
}

