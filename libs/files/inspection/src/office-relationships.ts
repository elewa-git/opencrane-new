/** @file Resolve Office document links in their declared XML namespace before allowing them. */

import { z } from 'zod';

import { InspectionRefusal } from './inspection-refusal.ts';

const relationshipSchema = z.strictObject({
  '@_Id': z.string(),
  '@_Type': z.string(),
  '@_Target': z.string(),
  '@_TargetMode': z.enum(['Internal', 'External']).optional(),
});
// The XML parser supplies attributes as strings, including local namespace declarations.
const relationshipAttributes = z.record(z.string(), z.string());
const relationshipChildren = z.array(relationshipAttributes);
const xmlObjectSchema = z.record(z.string(), z.unknown());
const relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** Check the namespace in scope for each relationship element. */
function resolveRelationshipElement(
  qualifiedName: string,
  value: unknown,
  expectedName: string,
  inheritedNamespaces: Map<string, string>,
) {
  const content = xmlObjectSchema.parse(value === '' ? {} : value);
  const namespaces = new Map(inheritedNamespaces);
  for (const [name, declaration] of Object.entries(content)) {
    if (name === '@_xmlns') {
      namespaces.set('', z.string().parse(declaration));
      delete content[name];
    } else if (name.startsWith('@_xmlns:')) {
      namespaces.set(name.slice('@_xmlns:'.length), z.string().parse(declaration));
      delete content[name];
    }
  }
  const names = qualifiedName.split(':');
  const localName = names.pop();
  const prefix = names.pop() ?? '';
  const namespace = namespaces.get(prefix);
  // Resolve each declaration where it applies; stripping prefixes would hide wrong namespaces.
  const unqualified = !prefix && namespace === undefined;
  const emptyPrefix = qualifiedName.startsWith(':');
  if (emptyPrefix || names.length || localName !== expectedName ||
      (!unqualified && namespace !== relationshipNamespace)) {
    throw new InspectionRefusal('invalid_file');
  }
  return { content, namespaces };
}

/** Read the declared relationships without trusting their XML prefixes. */
function readRelationships(metadata: unknown) {
  const document = xmlObjectSchema.parse(metadata);
  delete document['?xml'];
  const roots = Object.entries(document);
  if (roots.length !== 1) {
    throw new InspectionRefusal('invalid_file');
  }
  const [rootName, rootValue] = roots[0]!;
  const root = resolveRelationshipElement(rootName, rootValue, 'Relationships', new Map<string, string>());
  const entries: z.infer<typeof relationshipSchema>[] = [];
  for (const [name, value] of Object.entries(root.content)) {
    const children = relationshipChildren.parse(Array.isArray(value) ? value : [value]);
    for (const child of children) {
      const resolved = resolveRelationshipElement(name, child, 'Relationship', root.namespaces);
      entries.push(relationshipSchema.parse(resolved.content));
    }
  }
  return entries;
}

/** Check the destination and purpose of links in the document. */
export function inspectRelationships(metadata: unknown) {
  const entries = readRelationships(metadata);
  for (const entry of entries) {
    if (entry['@_TargetMode'] !== 'External') continue;
    const type = entry['@_Type'];
    const transitional = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    const strict = 'http://purl.oclc.org/ooxml/officeDocument/relationships/';
    if ((type !== `${transitional}hyperlink` && type !== `${strict}hyperlink`) ||
        !/^(?:https?:\/\/|mailto:)/iu.test(entry['@_Target'])) {
      throw new InspectionRefusal('external_link');
    }
  }
}
