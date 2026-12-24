/** @file Describe the JSON tree used to match a tool request to its recorded digest. */

/** Distinguish the five representations kept in the saved request tree. */
export const JsonKind = {
  /** Keep the decoded text without its surrounding quotes. */
  String: 'string',
  /** Keep the exact digits and exponent as text. */
  Number: 'number',
  /** Represent true, false and null by their JavaScript values. */
  Literal: 'literal',
  /** Index fields by their decoded keys, preserving the order they arrived in. */
  Object: 'object',
  /** Keep each element in the order it arrived. */
  Array: 'array',
} as const;

/** Keep the input text needed for comparison alongside the decoded fields. */
export interface JsonValue {
  /** Sort object keys and keep numeric tokens unchanged. */
  canonical: string;
  /** Retain a number as its original text, even if it exceeds JavaScript precision. */
  value: string | boolean | null | Map<string, JsonValue> | JsonValue[];
  /** Distinguish a number from a quoted string, including when both contain only digits. */
  kind: typeof JsonKind[keyof typeof JsonKind];
}
