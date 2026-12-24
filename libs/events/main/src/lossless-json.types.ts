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

/** Keep the original spelling alongside the value produced by a specific parser branch. */
interface JsonNode<Kind extends typeof JsonKind[keyof typeof JsonKind], Value>
{
  /** Sort object keys and keep numeric tokens unchanged. */
  canonical: string;
  /** Preserve number tokens as text, including those outside JavaScript's numeric range. */
  value: Value;
  /** Tell readers which representation the parser returned. */
  kind: Kind;
}

/** Narrow the decoded value with its kind before using a target in a tool approval. */
export type JsonValue =
  | JsonNode<typeof JsonKind.String, string>
  | JsonNode<typeof JsonKind.Number, string>
  | JsonNode<typeof JsonKind.Literal, boolean | null>
  | JsonNode<typeof JsonKind.Object, Map<string, JsonValue>>
  | JsonNode<typeof JsonKind.Array, JsonValue[]>;
