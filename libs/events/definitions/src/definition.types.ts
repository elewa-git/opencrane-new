/** @file Describe the fields a domain supplies when it registers a saved event. */
import type { z } from 'zod';

/** Describe one saved event and the example used to check its fields. */
export interface EventDefinition<DataSchema extends z.ZodType = z.ZodType> {
  /** The event type, in past tense, e.g. "member.joined". */
  readonly type: string;
  /** The stream-type prefix this event is appended to, e.g. "member" for `member-<user>`. */
  readonly stream: string;
  /** One line describing what the event means. */
  readonly description: string;
  /** The zod schema for this event's `data` field. */
  readonly dataSchema: DataSchema;
  /** One valid `data` value for this event type. */
  readonly example: z.infer<DataSchema>;
}
