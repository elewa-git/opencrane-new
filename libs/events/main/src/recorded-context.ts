import { memoryContextRecordedEventSchema } from './memory-context.ts';

/** Require the original writer and conversation before trusting a saved turn or its revisions. */
export function readRecordedContext(encoded: string)
{
  return memoryContextRecordedEventSchema.parse(JSON.parse(encoded));
}
