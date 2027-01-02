/** @file Register file publication, scanning and delivery in the conversation history. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { recordIdSchema } from '@opencrane/events-fields/ids';

import { AttachmentMime, FileDeliveryOutcome } from './file-delivery.ts';
import { DocumentRefusal, FileEventType, FileScanResult } from './file-event-type.ts';

const maximumDimensionPixels = 4096;
/** Limit a single uploaded file to 20 MiB, including a screenshot submitted as a file. */
export const maximumFileBytes = 20 * 1024 * 1024;
const maximumPublishedFiles = 16;
const maximumReportsWithRefusal = maximumPublishedFiles + 1;
const text = z.string();
const integer = z.int();
const positiveInteger = integer.positive();
const dimension = positiveInteger.max(maximumDimensionPixels);
const fileSize = positiveInteger.max(maximumFileBytes);
const fileName = text.regex(/^[\w][\w .()-]{0,119}$/u);
const fileDigest = text.regex(/^[a-f0-9]{64}$/u);
const outdatedList = z.literal(FileScanResult.Outdated);
const id = recordIdSchema;
const screenshot = z.strictObject({
  computerId: id,
  generation: positiveInteger,
  capturedAt: z.iso.datetime(),
  width: dimension,
  height: dimension,
});
const identity = {
  turnId: id.optional(),
  conversationId: id,
  fileId: id,
  uploadedBy: id,
  name: fileName,
  size: fileSize,
  sha256: fileDigest,
  screenshot: screenshot.optional(),
};

/** Check the stored object and any warning about the age of the virus list. */
export const fileUploadedDataSchema = z.strictObject({
  ...identity,
  mime: text.min(1),
  objectKey: text.regex(/^[\w/-]{1,800}$/u),
  scanWarning: outdatedList.optional(),
});

/** Record the refused file’s identity and the scanner’s reason. */
export const fileRejectedDataSchema = z.strictObject({
  ...identity,
  reason: z.literal(FileScanResult.Infected),
});

const deliveryOutcome = z.enum([FileDeliveryOutcome.Saved, FileDeliveryOutcome.KeptExisting]);

/** Check the Computer and digest before recording the delivery outcome. */
export const fileDeliveredDataSchema = z.strictObject({
  conversationId: id,
  fileId: id,
  computerId: id,
  sha256: identity.sha256,
  outcome: deliveryOutcome.optional(),
});

const example = {
  conversationId: 'conv_1',
  fileId: 'file_1',
  uploadedBy: 'mem_1',
  name: 'notes.txt',
  size: 5,
  sha256: 'a'.repeat(64),
};
const publicationStarted = z.strictObject({
  conversationId: id,
  turnId: id,
  digest: fileDigest,
});

/** Use the same event names and data checks for registration and replay. */
export const fileEvents = [
  event(FileEventType.PublicationStarted, 'conversation',
    'The server bound a turn to its reported file set before publishing any bytes.',
    publicationStarted, { conversationId: 'conv_1', turnId: 'turn_1',
      digest: example.sha256 }),
  event(FileEventType.Uploaded, 'conversation',
    'The scan found no malware. The file was stored with any virus list warning.',
    fileUploadedDataSchema,
    { ...example, mime: AttachmentMime.PlainText, objectKey: 'silo/conv_1/file_1' }),
  event(FileEventType.Rejected, 'conversation', 'The scanner refused an infected upload.',
    fileRejectedDataSchema, { ...example, reason: FileScanResult.Infected }),
  event(FileEventType.Delivered, 'conversation', 'The computer acknowledged a verified workspace file.',
    fileDeliveredDataSchema, {
      conversationId: 'conv_1', fileId: 'file_1', computerId: 'computer_1', sha256: example.sha256,
    }),
] as const;

const inspectionReasons = Object.values(DocumentRefusal);
const refusalReasons = [...inspectionReasons, FileScanResult.Infected] as const;

/** Explain why an assistant could not publish a file from its turn. */
export const artifactRefusalSchema = z.enum(refusalReasons);

const published = z.strictObject({
  id: fileDigest,
  name: fileName,
  size: fileSize,
  sha256: fileDigest,
});
const refused = z.strictObject({
  id: fileDigest,
  reason: artifactRefusalSchema,
});
const artifact = z.union([published, refused]);
const reports = z.array(artifact);
const boundedReports = reports.max(maximumReportsWithRefusal);

/** Check the reported files and allow a final refusal when the list is full. */
export const artifactListSchema = boundedReports.refine(hasBoundedArtifactCount);

/** Permit a seventeenth entry only when it reports a refusal. */
function hasBoundedArtifactCount(files: z.output<typeof artifact>[]): boolean
{
  if (files.length <= maximumPublishedFiles)
    return true;
  const last = files[maximumPublishedFiles];
  return last !== undefined && 'reason' in last;
}
