/** @file Preserve the exact spelling of numbers when comparing saved JSON requests. */
import { z } from 'zod';

import { sha256Hex } from '@opencrane/events-digest';
import { JsonKind, type JsonValue } from './lossless-json.types.ts';

/** Use the same delimiters when reading and reconstructing JSON. */
const punctuation = {
  ObjectStart: '{',
  ObjectEnd: '}',
  ArrayStart: '[',
  ArrayEnd: ']',
  Quote: '"',
  Escape: '\\',
  Separator: ',',
  KeyEnd: ':',
} as const;

const maximumDepth = 64;
const forbiddenKeys = new Set(['__proto__', 'constructor']);
const jsonString = z.string();
const whitespace = /[\x20\t\r\n]/u;
const unpairedSurrogate = /[\uD800-\uDFFF]/u;
const scalarToken = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/u;
const literalValues = new Map<string, boolean | null>([
  ['true', true],
  ['false', false],
  ['null', null],
]);

/** Refuse ambiguous input before a caller can use it to identify a request. */
function invalid(): never
{
  throw new Error('Invalid or ambiguous JSON');
}

/** Retain numeric text so that rounding cannot change which request a member approved. */
function scalar(token: string): JsonValue
{
  const value = literalValues.get(token);
  if (value === undefined)
    return { kind: JsonKind.Number, canonical: token, value: token };
  return { kind: JsonKind.Literal, canonical: token, value };
}

/** Sort keys by UTF-16 code units without changing the order of the received fields. */
function objectValue(fields: Map<string, JsonValue>): JsonValue
{
  const keys = [...fields.keys()];
  keys.sort();
  const pairs: string[] = [];
  for (const key of keys)
  {
    const field = fields.get(key);
    if (!field)
      return invalid();
    const quotedKey = JSON.stringify(key);
    pairs.push(quotedKey + punctuation.KeyEnd + field.canonical);
  }
  const content = pairs.join(punctuation.Separator);
  const canonical = punctuation.ObjectStart + content + punctuation.ObjectEnd;
  return { kind: JsonKind.Object, value: fields, canonical };
}

/** Use the already checked spelling of each item when composing an array. */
function itemText(item: JsonValue): string
{
  return item.canonical;
}

/** Track the next unread character as each nested value consumes its own delimiters. */
class JsonReader
{
  private readonly text: string;
  private offset = 0;

  /** Keep a separate position for each request, including concurrent tool calls. */
  constructor(text: string)
  {
    this.text = text;
  }

  /** Refuse a second value or trailing bytes after the first complete value. */
  document(): JsonValue
  {
    const value = this.read(0);
    this.skipSpace();
    if (this.offset !== this.text.length)
      return invalid();
    return value;
  }

  /** Skip only the four whitespace characters allowed between JSON tokens. */
  private skipSpace(): void
  {
    while (this.offset < this.text.length && whitespace.test(this.text.charAt(this.offset)))
      this.offset++;
  }

  /** Find the closing quote before decoding escapes so a quoted number stays a string. */
  private readString(): string
  {
    const start = this.offset++;
    while (this.offset < this.text.length)
    {
      const character = this.text[this.offset++];
      if (character === punctuation.Escape)
      {
        this.offset++;
        continue;
      }
      if (character === punctuation.Quote)
      {
        const encoded = this.text.slice(start, this.offset);
        const decoded = jsonString.parse(JSON.parse(encoded));
        if (unpairedSurrogate.test(decoded))
          return invalid();
        return decoded;
      }
    }
    return invalid();
  }

  /** Check names after decoding so an escaped copy of a key cannot replace its value. */
  private readField(fields: Map<string, JsonValue>, depth: number): void
  {
    if (this.text[this.offset] !== punctuation.Quote)
      return invalid();
    const key = this.readString();
    this.skipSpace();
    if (fields.has(key) || forbiddenKeys.has(key))
      return invalid();
    if (this.text[this.offset++] !== punctuation.KeyEnd)
      return invalid();
    const value = this.read(depth);
    fields.set(key, value);
  }

  /** Require a value after each comma and the correct closing bracket. */
  private collection(isObject: boolean, depth: number): JsonValue
  {
    this.offset++;
    this.skipSpace();
    const fields = new Map<string, JsonValue>();
    const elements: JsonValue[] = [];
    const close = isObject ? punctuation.ObjectEnd : punctuation.ArrayEnd;
    if (this.text[this.offset] !== close)
    {
      for (;;)
      {
        this.skipSpace();
        if (isObject)
          this.readField(fields, depth + 1);
        else
          elements.push(this.read(depth + 1));
        this.skipSpace();
        if (this.text[this.offset] !== punctuation.Separator)
          break;
        this.offset++;
      }
    }
    if (this.text[this.offset++] !== close)
      return invalid();
    if (isObject)
      return objectValue(fields);
    const items = elements.map(itemText);
    const content = items.join(punctuation.Separator);
    const canonical = punctuation.ArrayStart + content + punctuation.ArrayEnd;
    return { kind: JsonKind.Array, value: elements, canonical };
  }

  /** Bound recursion before consuming the next token, including an empty container. */
  private read(depth: number): JsonValue
  {
    if (depth > maximumDepth)
      return invalid();
    this.skipSpace();
    const character = this.text[this.offset];
    if (character === punctuation.Quote)
    {
      const value = this.readString();
      return { kind: JsonKind.String, value, canonical: JSON.stringify(value) };
    }
    if (character === punctuation.ObjectStart || character === punctuation.ArrayStart)
      return this.collection(character === punctuation.ObjectStart, depth);
    const token = scalarToken.exec(this.text.slice(this.offset))?.[0];
    if (!token)
      return invalid();
    this.offset += token.length;
    return scalar(token);
  }
}

/** Read one complete value under the lossless-json-v1 rules and hash the checked text. */
export function losslessJson(text: string)
{
  const reader = new JsonReader(text);
  const result = reader.document();
  return { ...result, digest: sha256Hex(result.canonical) };
}
