import { z } from 'zod';

const bodySchema = z.looseObject({
  type: z.enum(['object', 'string', 'number', 'integer', 'boolean', 'null', 'array']).optional(),
  required: z.array(z.string()).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  const: z.unknown().optional(),
  enum: z.array(z.unknown()).optional(),
  format: z.string().optional(),
  minLength: z.number().int().nonnegative().optional(),
  minimum: z.number().optional(),
  items: z.unknown().optional(),
  minItems: z.number().int().nonnegative().optional(),
});

const formattedStrings: Record<string, string> = {
  uuid: '00000000-0000-4000-8000-000000000001',
  'date-time': '2026-01-01T00:00:00Z',
  date: '2026-01-01',
  time: '00:00:00Z',
  email: ['probe', 'example.invalid'].join('@'),
  uri: 'https://example.invalid/',
  hostname: 'example.invalid',
  ipv4: '127.0.0.1',
  ipv6: '::1',
};

export function minimalWriteBody(rawSchema: unknown = {}): unknown {
  const schema = bodySchema.parse(rawSchema);
  if (schema.const !== undefined) {
    return schema.const;
  }
  if (schema.enum) {
    return schema.enum[0];
  }
  switch (schema.type ?? 'object') {
    case 'object': {
      const body: Record<string, unknown> = {};
      for (const name of schema.required ?? []) {
        body[name] = minimalWriteBody(schema.properties?.[name]);
      }
      return body;
    }
    case 'string': {
      if (schema.format) {
        const value = formattedStrings[schema.format];
        if (value === undefined) {
          throw new Error(`The request fixture cannot fill format ${schema.format}`);
        }
        return value;
      }
      return 'a'.repeat(schema.minLength ?? 1);
    }
    case 'number':
    case 'integer':
      return schema.minimum ?? 0;
    case 'boolean':
      return false;
    case 'null':
      return null;
    case 'array': {
      const values: unknown[] = [];
      for (let index = 0; index < (schema.minItems ?? 0); index += 1) {
        const itemSchema = schema.items;
        if (Array.isArray(itemSchema)) {
          throw new Error('The request fixture cannot fill tuple items');
        }
        values.push(minimalWriteBody(itemSchema));
      }
      return values;
    }
  }
}
