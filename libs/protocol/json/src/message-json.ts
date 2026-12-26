/** @file Check extra message fields while keeping the original keys and nested values. */

import { z } from 'zod';

interface JsonVisit
{
  value: object;
  leaving: boolean;
}

/** Check a primitive now and save each container for the next step. */
function queueValue<Value>(value: Value, pending: JsonVisit[]): boolean
{
  if (value === null || typeof value === 'string' || typeof value === 'boolean')
    return true;
  // JSON.parse can produce infinity for a large exponent. Let the field's own rule decide.
  if (typeof value === 'number')
    return !Number.isNaN(value);
  if (typeof value !== 'object')
    return false;

  const visit = { value, leaving: false };
  pending.push(visit);
  return true;
}

/** Check even an own key called __proto__. Copying a record can silently discard it. */
function queueFields<Container extends object>(value: Container, pending: JsonVisit[]): boolean
{
  const list: boolean = Array.isArray(value);
  const prototype = Reflect.getPrototypeOf(value);
  if (!list && prototype !== Object.prototype && prototype !== null)
    return false;

  let count = 0;
  for (const key in value)
  {
    if (!Object.hasOwn(value, key))
      continue;
    if (list && key !== String(count))
      return false;
    if (!queueValue(value[key], pending))
      return false;
    count++;
  }
  return !Array.isArray(value) || count === value.length;
}

/** Check deep messages without recursion. Only a reference to an ancestor forms a cycle. */
function isMessageJson<Value>(value: Value): boolean
{
  const pending: JsonVisit[] = [];
  if (!queueValue(value, pending))
    return false;

  const ancestors = new Set<object>();
  while (pending.length)
  {
    const visit = pending.pop()!;
    if (visit.leaving)
    {
      ancestors.delete(visit.value);
      continue;
    }
    if (ancestors.has(visit.value))
      return false;
    ancestors.add(visit.value);
    visit.leaving = true;
    pending.push(visit);
    if (!queueFields(visit.value, pending))
      return false;
  }
  return true;
}

/** Preserve the original fields for the event registry or the screen that reads them. */
export const messageJsonSchema = z.custom<z.core.util.JSONType>(isMessageJson);

/** Require named fields before looking up a value, including fields from newer senders. */
function hasMessageFields<Value>(value: Value): boolean
{
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    return false;
  return isMessageJson(value);
}

/** Validate a whole object without replacing it or dropping keys such as __proto__. */
export const messageObjectSchema = z.custom<Record<string, z.core.util.JSONType>>(hasMessageFields);
