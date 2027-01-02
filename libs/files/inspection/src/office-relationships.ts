/** @file Resolve Office document links in their declared XML namespace before allowing them. */

import { z } from 'zod';

import { DocumentRefusal } from '@opencrane/events-files/names';

import { InspectionRefusal } from './inspection-refusal.ts';

/** Decide which relationships need the stricter rules for external targets. */
const TargetMode = {
  /** Refer to another part of the same Office document. */
  Internal: 'Internal',
  /** Check the purpose and URL of a link outside this document. */
  External: 'External',
} as const;
const targetMode = z.enum(TargetMode);
const relationshipSchema = z.strictObject({
  '@_Id': z.string(),
  '@_Type': z.string(),
  '@_Target': z.string(),
  '@_TargetMode': targetMode.optional(),
});
// The XML parser supplies attributes as strings, including local namespace declarations.
const relationshipAttributes = z.record(z.string(), z.string());
const relationshipChildren = z.array(relationshipAttributes);

// The XML reader decodes tag text as strings, numbers or booleans. Check each
// nested element only when reading it, without copying the entire document tree.
const nestedElement = z.custom<object>(z.util.isObject);
const repeatedElement = z.custom<object>(Array.isArray);
const xmlValue = z.union([z.string(), z.number(), z.boolean(), nestedElement, repeatedElement]);
type XmlValue = z.output<typeof xmlValue>;

/** Read one XML level before checking the names and attributes that apply to the part. */
export const xmlObjectSchema = z.record(z.string(), xmlValue);

type XmlDocument = z.output<typeof xmlObjectSchema>;

const declarationText = z.string();
const defaultPrefix = '';
const emptyElement = '';
const defaultNamespace = '@_xmlns';
const namedNamespace = '@_xmlns:';
const relationshipRoot = 'Relationships';
const relationshipElement = 'Relationship';
const relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';

// Both Office standards permit a document to link to a web page or email address.
const hyperlinkTypes = new Set([
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  'http://purl.oclc.org/ooxml/officeDocument/relationships/hyperlink',
]);

/** Check the namespace in scope for each relationship element. */
function resolveRelationshipElement(
  qualifiedName: string,
  value: XmlValue,
  expectedName: string,
  inheritedNamespaces: Map<string, string>,
)
{
  const content = xmlObjectSchema.parse(value === emptyElement ? {} : value);
  const namespaces = new Map(inheritedNamespaces);
  for (const [name, declaration] of Object.entries(content)) {
    if (name === defaultNamespace) {
      namespaces.set(defaultPrefix, declarationText.parse(declaration));
      delete content[name];
    } else if (name.startsWith(namedNamespace)) {
      namespaces.set(name.slice(namedNamespace.length), declarationText.parse(declaration));
      delete content[name];
    }
  }
  const names = qualifiedName.split(':');
  const localName = names.pop();
  const prefix = names.pop() ?? defaultPrefix;
  const namespace = namespaces.get(prefix);
  // Resolve each declaration where it applies; stripping prefixes would hide wrong namespaces.
  const unqualified = !prefix && namespace === undefined;
  const emptyPrefix = qualifiedName.startsWith(':');
  if (emptyPrefix || names.length || localName !== expectedName ||
      (!unqualified && namespace !== relationshipNamespace)) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile);
  }
  return { content, namespaces };
}

/** Read the declared relationships without trusting their XML prefixes. */
function readRelationships(metadata: XmlDocument)
{
  const document = { ...metadata };
  delete document['?xml'];
  const roots = Object.entries(document);
  const firstRoot = roots[0];
  if (!firstRoot || roots.length !== 1) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile);
  }
  const [rootName, rootValue] = firstRoot;
  const inherited = new Map<string, string>();
  const root = resolveRelationshipElement(rootName, rootValue, relationshipRoot, inherited);
  const entries: z.infer<typeof relationshipSchema>[] = [];
  for (const [name, value] of Object.entries(root.content)) {
    const children = relationshipChildren.parse(Array.isArray(value) ? value : [value]);
    for (const child of children) {
      const resolved = resolveRelationshipElement(name, child, relationshipElement, root.namespaces);
      entries.push(relationshipSchema.parse(resolved.content));
    }
  }
  return entries;
}

/** Check the destination and purpose of links in the document. */
export function inspectRelationships(metadata: XmlDocument)
{
  const entries = readRelationships(metadata);
  for (const entry of entries) {
    if (entry['@_TargetMode'] !== TargetMode.External)
      continue;
    const type = entry['@_Type'];
    if (!hyperlinkTypes.has(type) ||
        !/^(?:https?:\/\/|mailto:)/iu.test(entry['@_Target'])) {
      throw new InspectionRefusal(DocumentRefusal.ExternalLink);
    }
  }
}
