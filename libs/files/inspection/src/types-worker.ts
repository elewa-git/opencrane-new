/** @file Check file contents inside the bounded worker that Server supplies. */

import { extname } from 'node:path';

import * as cfb from 'cfb';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { fileTypeFromBuffer, type FileTypeResult } from 'file-type';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';

import { AttachmentMime } from '@opencrane/events-files/delivery';
import { DocumentRefusal } from '@opencrane/events-files/names';

import { InspectionMessage, InspectionRefusal, inspectionReason } from './inspection-refusal.ts';
import { inspectRelationships, xmlObjectSchema } from './office-relationships.ts';

const imageAndPdfTypes = new Map([
  ['pdf', AttachmentMime.Pdf],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['bmp', 'image/bmp'],
  ['tif', 'image/tiff'],
  ['tiff', 'image/tiff'],
]);
const textTypes = new Set(['txt', 'md', 'csv', 'json']);
const svgExtension = 'svg';
const xmlMime = 'application/xml';
const svgMime = 'image/svg+xml';
const executablePrefix = Buffer.from('MZ\0\0');

/** Pair each Office archive with the main XML part its format requires. */
const officeArchives = new Map([
  ['docx', {
    main: 'word/document.xml',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }],
  ['xlsx', {
    main: 'xl/workbook.xml',
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }],
  ['pptx', {
    main: 'ppt/presentation.xml',
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  }],
]);
const zipExtension = 'zip';
const contentTypesPart = '[Content_Types].xml';
const maximumExpandedBytes = 80 * 1024 * 1024;
const maximumParts = 2000;
const maximumXmlBytes = 8 * 1024 * 1024;
const encryptedEntryFlag = 1;

/** Identify the main stream in older Office containers before checking its bytes. */
const LegacyStream = {
  /** Check the Word document header for encryption. */
  Word: 'WordDocument',
  /** Read workbook records to find encrypted or executable sheets. */
  Workbook: 'Workbook',
  /** Require the presentation stream in a PowerPoint document. */
  Presentation: 'PowerPoint Document',
} as const;

type LegacyFormat = {
  stream: typeof LegacyStream[keyof typeof LegacyStream];
  mime: string;
};
const legacyFormats = new Map<string, LegacyFormat>([
  ['doc', { stream: LegacyStream.Word, mime: 'application/msword' }],
  ['xls', { stream: LegacyStream.Workbook, mime: 'application/vnd.ms-excel' }],
  ['ppt', { stream: LegacyStream.Presentation, mime: 'application/vnd.ms-powerpoint' }],
]);
const compoundBufferInput = 'buffer' as const;
const compoundFileSignature = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const wordFlagsOffset = 10;
const wordProtectionMask = 0x8100;

type OfficeBudget = { bytes: number; parts: number };

/** Check the declared Office format and apply one set of limits across embedded files. */
async function office(
  bytes: Buffer,
  required: string,
  budget: OfficeBudget,
  depth: number,
)
{
  const zip = await new Promise<ZipFile>(openArchive);
  await new Promise<void>(inspectArchive);

  /** Open one archive for sequential inspection. */
  function openArchive(resolve: (zip: ZipFile) => void, reject: (error: Error) => void)
  {
    /** Stop inspection when the document cannot be opened as an archive. */
    function opened(error: Error | null, archive?: ZipFile)
    {
      if (error || !archive) {
        reject(new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice));
        return;
      }
      resolve(archive);
    }
    const options = { lazyEntries: true };
    fromBuffer(bytes, options, opened);
  }

  /** Inspect each entry before requesting another from the archive. */
  function inspectArchive(resolve: () => void, reject: (error: Error) => void)
  {
    let content = false;
    let types = false;
    /** Close the archive when any part of the document fails inspection. */
    function refuse(error: Error)
    {
      zip.close();
      const reason = error instanceof Error ? inspectionReason(error) : DocumentRefusal.InvalidFile;
      reject(new InspectionRefusal(reason));
    }
    /** Require the main document before accepting the archive. */
    function finished()
    {
      if (content && types) {
        resolve();
      } else {
        reject(new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice));
      }
    }
    /** Request another part only after checking the previous one. */
    function next()
    {
      zip.readEntry();
    }
    /** Check the part and any embedded workbook against the remaining limits. */
    async function inspect(entry: Entry)
    {
      checkOfficeEntry(entry, budget, depth);
      content ||= entry.fileName === required;
      types ||= entry.fileName === contentTypesPart;
      if (/embeddings\//iu.test(entry.fileName)) {
        const workbook = await readOfficePart(zip, entry);
        await inspectFile('workbook.xlsx', workbook, budget, depth + 1);
      } else {
        await inspectOfficeXml(zip, entry, required);
      }
    }
    /** Wait for this entry to finish before advancing the archive. */
    function received(entry: Entry)
    {
      const inspection = inspect(entry);
      const advancing = inspection.then(next);
      void advancing.catch(refuse);
    }
    /** Translate unsafe entry names into a fixed refusal reason. */
    function archiveFailed(error: Error)
    {
      if (/invalid relative path|absolute path|invalid characters/iu.test(error.message)) {
        refuse(new InspectionRefusal(DocumentRefusal.UnsafeName));
        return;
      }
      refuse(error);
    }
    zip.on('error', archiveFailed);
    zip.on('entry', received);
    zip.on('end', finished);
    zip.readEntry();
  }
}

/** Check size, part count, names and content restrictions before expanding a part. */
function checkOfficeEntry(entry: Entry, budget: OfficeBudget, depth: number)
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
function readOfficePart(zip: ZipFile, entry: Entry): Promise<Buffer>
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

/** Require an SVG root and refuse declarations that can refer to external data. */
function inspectSvg(bytes: Buffer): string
{
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // Reject declarations that could make XML depend on other files or entities.
  if (/<!DOCTYPE|<!ENTITY/iu.test(text) || XMLValidator.validate(text) !== true) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.UnsupportedFormat);
  }
  const parser = new XMLParser();
  const document = xmlObjectSchema.safeParse(parser.parse(text));
  if (!document.success || !('svg' in document.data)) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  return svgMime;
}

/** Scan one character at a time so a full-size report fits in the inspection worker. */
function hasControlCharacter(text: string): boolean
{
  for (const character of text) {
    if (character.charCodeAt(0) < 32 && !'\t\n\r'.includes(character))
      return true;
  }
  return false;
}

/** Reject binary content presented as a plain text upload. */
function inspectPlainText(bytes: Buffer): string
{
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const hasControlCharacters = hasControlCharacter(text);
  const hasActiveContent = /^\s*(?:#!|<svg|<!doctype html|<html)/iu.test(text);
  if (hasControlCharacters || hasActiveContent) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  return AttachmentMime.PlainText;
}

/** Apply the SVG checks even when the detector reports XML. */
function shouldInspectSvg(extension: string, detectedMime: string | undefined): boolean
{
  if (extension !== svgExtension)
    return false;
  // Check XML-detected SVG with the same root and declaration rules as other SVG files.
  return detectedMime === undefined || detectedMime === xmlMime;
}

/** Treat an unrecognised file as text only if it lacks the executable signature. */
function shouldInspectText(extension: string, detected: FileTypeResult | undefined, bytes: Buffer)
{
  if (!textTypes.has(extension) || detected)
    return false;
  const prefix = bytes.subarray(0, executablePrefix.length);
  return !prefix.equals(executablePrefix);
}

/** Check the claimed extension against the file contents and inspect recognised formats. */
export async function inspectFile(
  name: string,
  bytes: Buffer,
  budget: OfficeBudget,
  depth: number,
): Promise<string>
{
  const suffix = extname(name);
  const bareExtension = suffix.slice(1);
  const extension = bareExtension.toLowerCase();
  if (!bytes.length) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.UnsupportedFormat);
  }
  if (!/^[\w][\w .()-]{0,119}$/u.test(name)) {
    throw new InspectionRefusal(DocumentRefusal.UnsafeName, InspectionMessage.UnsupportedFormat);
  }
  const detected = await fileTypeFromBuffer(bytes);
  if (shouldInspectSvg(extension, detected?.mime)) {
    return inspectSvg(bytes);
  }
  if (shouldInspectText(extension, detected, bytes)) {
    return inspectPlainText(bytes);
  }
  const legacy = legacyFormats.get(extension);
  if (legacy)
    return legacyOffice(bytes, legacy);
  const archive = officeArchives.get(extension);
  const mime = archive?.mime ?? imageAndPdfTypes.get(extension);
  if (!mime) {
    throw new InspectionRefusal(DocumentRefusal.UnsupportedFormat, InspectionMessage.UnsupportedFormat);
  }
  if (!detected) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  const isOfficeZip = detected.ext === zipExtension && archive !== undefined;
  if (detected.mime !== mime && !isOfficeZip) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  if (archive)
    await office(bytes, archive.main, budget, depth);
  return mime;
}

/** Validate older Office containers and check their required document streams. */
function legacyOffice(bytes: Buffer, format: LegacyFormat)
{
  const signature = bytes.subarray(0, compoundFileSignature.length);
  if (!signature.equals(compoundFileSignature)) {
    throw new InspectionRefusal(DocumentRefusal.ContentMismatch, InspectionMessage.UnsupportedFormat);
  }
  let container: cfb.CFB$Container;
  try {
    const options = { type: compoundBufferInput };
    container = cfb.read(bytes, options);
  } catch {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice);
  }
  const paths = container.FullPaths;
  const { stream, mime } = format;
  for (const path of paths) {
    if (/VBA/iu.test(path)) {
      throw new InspectionRefusal(DocumentRefusal.Macros);
    }
    if (/ObjectPool/iu.test(path)) {
      throw new InspectionRefusal(DocumentRefusal.EmbeddedObject);
    }
    if (/EncryptedPackage|EncryptionInfo|EncryptedSummary/iu.test(path)) {
      throw new InspectionRefusal(DocumentRefusal.Encrypted);
    }
  }
  /** Confirm the container lists the expected document stream. */
  function isMainStream(path: string)
  {
    return path.endsWith('/' + stream);
  }
  if (!paths.some(isMainStream)) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile);
  }
  /** Find the entry holding the main document bytes. */
  function isMainEntry(entry: cfb.CFB$Entry)
  {
    return entry.name === stream;
  }
  const entry = container.FileIndex.find(isMainEntry);
  if (!entry) {
    throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice);
  }
  const content = Buffer.from(entry.content);
  if (stream === LegacyStream.Workbook)
    inspectWorkbook(content);
  if (stream === LegacyStream.Word && content.length >= wordFlagsOffset + 2 &&
      (content.readUInt16LE(wordFlagsOffset) & wordProtectionMask)) {
    throw new InspectionRefusal(DocumentRefusal.Encrypted);
  }
  return mime;
}

/** Check both raw and decoded Office XML before accepting the part. */
async function inspectOfficeXml(zip: ZipFile, entry: Entry, main: string)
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

const recordHeaderBytes = 4;
const filePassRecord = 0x002f;
const boundSheetRecord = 0x0085;
const sheetTypeOffset = 9;
const minimumSheetRecordBytes = 6;
const worksheetAndChart = new Set([0, 2]);

/** Check the workbook records for encryption, macros and truncated data. */
function inspectWorkbook(bytes: Buffer)
{
  for (let offset = 0; offset + recordHeaderBytes <= bytes.length;) {
    const record = bytes.readUInt16LE(offset);
    const length = bytes.readUInt16LE(offset + 2);
    if (offset + recordHeaderBytes + length > bytes.length) {
      throw new InspectionRefusal(DocumentRefusal.InvalidFile, InspectionMessage.InvalidOffice);
    }
    if (record === filePassRecord) {
      throw new InspectionRefusal(DocumentRefusal.Encrypted);
    }
    if (record === boundSheetRecord && length >= minimumSheetRecordBytes &&
        !worksheetAndChart.has(bytes.readUInt8(offset + sheetTypeOffset))) {
      throw new InspectionRefusal(DocumentRefusal.Macros);
    }
    offset += recordHeaderBytes + length;
  }
}
