/**
 * @file Check Word, Excel and PowerPoint files in the older binary formats.
 *
 * These files have no separate parts to unpack, so their stream names and workbook records are
 * checked for macros, embedded objects and encryption.
 */
import * as cfb from 'cfb';
import { DocumentRefusal } from '@opencrane/events-files/names';
import { InspectionMessage, InspectionRefusal } from './inspection-refusal.ts';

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

/** Pair each older file extension with the stream and media type its contents must have. */
export const legacyFormats = new Map<string, LegacyFormat>([
  ['doc', { stream: LegacyStream.Word, mime: 'application/msword' }],
  ['xls', { stream: LegacyStream.Workbook, mime: 'application/vnd.ms-excel' }],
  ['ppt', { stream: LegacyStream.Presentation, mime: 'application/vnd.ms-powerpoint' }],
]);

const compoundBufferInput = 'buffer' as const;

const compoundFileSignature = Buffer.from('d0cf11e0a1b11ae1', 'hex');

const wordFlagsOffset = 10;

const wordProtectionMask = 0x8100;

/** Validate older Office containers and check their required document streams. */
export function legacyOffice(bytes: Buffer, format: LegacyFormat)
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
