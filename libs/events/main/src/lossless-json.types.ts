/** @file Describe the JSON tree used to match a tool request to its recorded digest. */

/** Keep the input text needed for comparison alongside the decoded fields. */
export interface JsonValue {
  /** Sort object keys and keep numeric tokens unchanged. */
  canonical: string;
  /** Retain a number as its original text, even if it exceeds JavaScript precision. */
  value: string | boolean | null | Map<string, JsonValue> | JsonValue[];
  /** Distinguish a number from a quoted string, including when both contain only digits. */
  kind: 'string' | 'number' | 'literal' | 'object' | 'array';
}
