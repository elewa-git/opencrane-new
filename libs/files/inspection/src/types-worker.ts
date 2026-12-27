/** @file Check file contents inside the bounded worker that Server supplies. */

import { extname } from 'node:path';

import { fileTypeFromBuffer, type FileTypeResult } from 'file-type';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';

import { AttachmentMime } from '@opencrane/events-files/delivery';
import { DocumentRefusal } from '@opencrane/events-files/names';

import { InspectionMessage, InspectionRefusal, inspectionReason } from './inspection-refusal.ts';
import type { OfficeBudget } from './models/office-budget.model.ts';
import {
  checkOfficeEntry, contentTypesPart, readOfficePart, inspectOfficeXml,
} from './office-parts.procedure-step.ts';
import { inspectSvg, inspectPlainText } from './text-formats.logic.ts';
import { legacyFormats, legacyOffice } from './legacy-office.logic.ts';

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
