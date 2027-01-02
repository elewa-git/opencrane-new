/** @file Describe the plain data the logger can safely copy before redaction. */

/** One JSON log value. A field can be absent before the logger writes the line. */
export type LogValue = string | number | boolean | null | undefined | LogFields | LogValue[];

/** Structured data to copy and redact, including nested fields with arbitrary names. */
export interface LogFields
{
  /** Keep each named field available to the redaction rules before writing the log. */
  [name: string]: LogValue;
}
