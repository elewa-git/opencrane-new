/** @file Inspect the fields declared in an event schema, including optional and nested ones. */
import { z } from 'zod';
import { getEventDefinition } from '@opencrane/events/event-lookup';

const inputFields = 'input';
const propertyMap = 'properties';
const schemaDocument = z.record(z.string(), z.json());

/** Fail the example if its named event has been removed from the registry. */
export function definitionFor(type: string)
{
  const entry = getEventDefinition(type);
  if (!entry)
    throw new Error(`Missing event definition for ${type}`);
  return entry;
}

/** Add a field to a copy of a real definition to prove a guard catches an invalid schema. */
export function withField(type: string, name: string, field: z.ZodType)
{
  const base = definitionFor(type).dataSchema;
  if (!(base instanceof z.ZodObject))
    throw new Error(`${type} is not an object schema`);
  const addition = { [name]: field };
  return base.extend(addition);
}

/** Inspect inputs before Zod can drop extra keys, or outputs when choosing sample records. */
export function schemaFields(schema: z.ZodType, io: z.core.ToJSONSchemaParams['io'] = inputFields)
{
  const options = { io };
  const document = z.toJSONSchema(schema, options);
  return schemaDocument.parse(document);
}

/** Visit every object and array, including fields hidden inside alternative schemas. */
export function declaredProperties(document: z.JSONType)
{
  const fields: Array<[name: string, schema: z.JSONType]> = [];
  function visit(node: z.JSONType)
  {
    if (Array.isArray(node)) {
      for (const item of node)
        visit(item);
      return;
    }
    if (typeof node !== 'object' || node === null)
      return;
    for (const [key, value] of Object.entries(node)) {
      if (key === propertyMap && typeof value === 'object' && value !== null) {
        const properties = Object.entries(value);
        fields.push(...properties);
      }
      visit(value);
    }
  }
  visit(document);
  return fields;
}
