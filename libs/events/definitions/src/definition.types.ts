/** @file Describe the fields a domain supplies when it registers a saved event. */
import type { z } from 'zod';

/** Describe one value that a writer can include in a saved event. */
type EventField = string | number | boolean | null | readonly EventField[] | EventPayload;

/**
 * Accept plain fields before the catalogue checks the named event's required data.
 * Writers can leave optional object fields undefined. They are omitted on the wire.
 */
export type EventPayload = {
  /** Preserve the field name and any nested records or lists selected by the writer. */
  readonly [field: string]: EventField | undefined;
};

/** Describe one saved event and the example used to check its fields. */
export interface EventDefinition<DataSchema extends z.ZodType = z.ZodType<EventPayload>>
{
  /** Name the saved change in the past tense, such as `member.joined`. */
  readonly type: string;
  /** Identify the stream prefix, such as `member` for `member-<user>`. */
  readonly stream: string;
  /** Explain what changed in one line. */
  readonly description: string;
  /** Check the event’s `data` field when parsing a saved change. */
  readonly dataSchema: DataSchema;
  /** Retain a record of plain fields even when a reader has only the event name. */
  readonly example: z.infer<DataSchema> & EventPayload;
}
