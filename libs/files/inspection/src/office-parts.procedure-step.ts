/**
 * @file Check each part inside a modern Office archive before it is accepted.
 *
 * An upload is refused if a part is too large, encrypted, unsafely named or able to run code.
 */
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { type Entry, type ZipFile } from 'yauzl';
import { DocumentRefusal } from '@opencrane/events-files/names';
import { InspectionMessage, InspectionRefusal } from './inspection-refusal.ts';
import { inspectRelationships, xmlObjectSchema } from './office-relationships.ts';
import type { OfficeBudget } from './models/office-budget.model.ts';

/** Name the part that lists the others. A real Office archive always has it. */
export const contentTypesPart = '[Content_Types].xml';

const maximumExpandedBytes = 80 * 1024 * 1024;

const maximumParts = 2000;

const maximumXmlBytes = 8 * 1024 * 1024;

const encryptedEntryFlag = 1;

/** Check size, part count, names and content restrictions before expanding a part. */
export function checkOfficeEntry(entry: Entry, budget: OfficeBudget, depth: number)
{
  // Count the embedded ZIP and its unpacked parts against the same upload limits.
  budget.bytes += entry.uncompressedSize;
  budget.parts++;
  const unsafePath = /^\/|(?:^|\/)\.\.(?:\/|$)|\\/u;
  const executable = /\.(?:exe|dll|com|js|vbs|zip|rar|7z)$/iu;
  if (budget.bytes > maximumExpandedBytes) {
    throw new InspectionRefusal(DocumentRefusal.TooLarge);
  }
  if (budget.parts > maximumParts) {
    throw new InspectionRefusal(DocumentRefusal.TooManyParts);
  }
  if (entry.generalPurposeBitFlag & encryptedEntryFlag) {
    throw new InspectionRefusal(DocumentRefusal.Encrypted);
  }
  if (unsafePath.test(entry.fileName) || executable.test(entry.fileName)) {
    throw new InspectionRefusal(DocumentRefusal.UnsafeName);
  }
  if (/vbaProject|macrosheets\/|dialogSheets\//iu.test(entry.fileName)) {
    throw new InspectionRefusal(DocumentRefusal.Macros);
  }
  if (/activeX|oleObject/iu.test(entry.fileName)) {
    throw new InspectionRefusal(DocumentRefusal.EmbeddedObject);
  }
  if (/embeddings\//iu.test(entry.fileName) &&
      (depth !== 0 || !/^(?:ppt|word|xl)\/embeddings\/[^/]+\.xlsx$/iu.test(entry.fileName))) {
    throw new InspectionRefusal(DocumentRefusal.EmbeddedObject);
  }
  if (/\.bin$/iu.test(entry.fileName) &&
      !/(?:^|\/)printerSettings\/printerSettings[^/]*\.bin$/iu.test(entry.fileName)) {
    throw new InspectionRefusal(DocumentRefusal.EmbeddedObject);
  }
}

/** Read one checked archive entry for inspection. */
export function readOfficePart(zip: ZipFile, entry: Entry): Promise<Buffer>
{
  return new Promise(read);
  /** Collect the entry only after its stream opens successfully. */
  function read(resolve: (bytes: Buffer) => void, reject: (error: Error) => void)
  {
    const parts: Buffer[] = [];
    /** Keep the parts of the entry in their original order. */
    function collect(part: Buffer)
    {
      parts.push(part);
    }
    /** Hand the complete entry to the parser once the stream ends. */
    function finished()
    {
      resolve(Buffer.concat(parts));
    }
    /** Fail inspection if the requested part cannot be read. */
    function opened(error: Error | null, stream?: NodeJS.ReadableStream)
    {
      if (error || !stream) {
        reject(new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice));
        return;
      }
      stream.on('error', reject);
      stream.on('data', collect);
      stream.on('end', finished);
    }
    zip.openReadStream(entry, opened);
  }
}

/** Check both raw and decoded Office XML before accepting the part. */
export async function inspectOfficeXml(zip: ZipFile, entry: Entry, main: string)
{
  const isRelationships = entry.fileName.endsWith('.rels');
  const isMetadata = entry.fileName === contentTypesPart || isRelationships;
  if (!isMetadata && entry.fileName !== main)
    return;
  if (entry.uncompressedSize > maximumXmlBytes) {
    throw new InspectionRefusal(DocumentRefusal.TooLarge);
  }
  const bytes = await readOfficePart(zip, entry);
  const text = bytes.toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile);
  }
  inspectActiveContent(text);
  const trimmed = text.trimStart();
  if (!trimmed.startsWith('<') || XMLValidator.validate(text) !== true) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice);
  }
  if (!isRelationships && /TargetMode\s*=\s*["']External["']/iu.test(text)) {
    throw new InspectionRefusal(DocumentRefusal.ExternalLink);
  }
  if (!isMetadata)
    return;
  // Parse the small metadata parts so escaped attributes cannot conceal active content.
  const options = { ignoreAttributes: false, parseAttributeValue: false, htmlEntities: true };
  const parser = new XMLParser(options);
  const metadata = xmlObjectSchema.parse(parser.parse(text));
  const decoded = JSON.stringify(metadata);
  inspectActiveContent(decoded);
  if (isRelationships) {
    inspectRelationships(metadata);
  } else if (/External/iu.test(decoded)) {
    throw new InspectionRefusal(DocumentRefusal.ExternalLink);
  }
}

/** Reject active content in Office metadata. */
function inspectActiveContent(value: string)
{
  if (/macroEnabled|macrosheet|vbaProject/iu.test(value)) {
    throw new InspectionRefusal(DocumentRefusal.Macros);
  }
  if (/activeX|oleObject/iu.test(value)) {
    throw new InspectionRefusal(DocumentRefusal.EmbeddedObject);
  }
}
