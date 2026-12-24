/** @file Describe the fields a domain supplies when it registers a saved event. */
import type { z } from 'zod';

/** Describe one saved event and the example used to check its fields. */
export interface EventDefinition<DataSchema extends z.ZodType = z.ZodType> {
  /** Name the saved change in the past tense, such as `member.joined`. */
  readonly type: string;
  /** Identify the stream prefix, such as `member` for `member-<user>`. */
  readonly stream: string;
  /** Explain what changed in one line. */
  readonly description: string;
  /** Check the event’s `data` field when parsing a saved change. */
  readonly dataSchema: DataSchema;
  /** Show one valid set of fields for this event. */
  readonly example: z.infer<DataSchema>;
}
