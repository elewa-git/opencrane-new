/** @file Register file publication, scanning and delivery in the conversation history. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { FileDeliveryOutcome } from './file-delivery.ts';

/** Distinguish the scan result from the Computer’s later acknowledgement. */
export const FileEventType = {
  /** Bind a turn to the list of files it is about to publish. */
  PublicationStarted: 'agent.file_publication_started',
  /** Record a scanned file and its storage location. */
  Uploaded: 'file.uploaded',
  /** Report a failed scan without making the file available. */
  Rejected: 'file.rejected',
  /** Confirm that the Computer handled the file without overwriting edits. */
  Delivered: 'file.delivered',
} as const;

const id = recordIdSchema;
const screenshot = z.object({ computerId: id, generation: z.int().positive(), capturedAt: z.iso.datetime(),
  width: z.int().positive().max(4096), height: z.int().positive().max(4096) }).strict();
const identity = { turnId: id.optional(), conversationId: id, fileId: id, uploadedBy: id, name: z.string().regex(/^[\w][\w .()-]{0,119}$/u),
  size: z.int().positive().max(20 * 1024 * 1024), sha256: z.string().regex(/^[a-f0-9]{64}$/u), screenshot: screenshot.optional() };

/** Check the stored object and any warning about the age of the virus list. */
export const fileUploadedDataSchema = z.strictObject({
  ...identity,
  mime: z.string().min(1),
  objectKey: z.string().regex(/^[\w/-]{1,800}$/u),
  scanWarning: z.literal('outdated').optional(),
});

/** Record the refused file’s identity and the scanner’s reason. */
export const fileRejectedDataSchema = z.object({ ...identity, reason: z.literal('infected') }).strict();

const deliveryOutcome = z.enum([FileDeliveryOutcome.Saved, FileDeliveryOutcome.KeptExisting]);

/** Check the Computer and digest before recording the delivery outcome. */
export const fileDeliveredDataSchema = z.strictObject({
  conversationId: id,
  fileId: id,
  computerId: id,
  sha256: identity.sha256,
  outcome: deliveryOutcome.optional(),
});
const example = { conversationId: 'conv_1', fileId: 'file_1', uploadedBy: 'mem_1', name: 'notes.txt', size: 5, sha256: 'a'.repeat(64) };
const publicationStarted = z.object({ conversationId: id, turnId: id,
  digest: z.string().regex(/^[a-f0-9]{64}$/u) }).strict();

/** Use the same event names and data checks for registration and replay. */
export const fileEvents = [
  event(FileEventType.PublicationStarted, 'conversation',
    'The server bound a turn to its reported file set before publishing any bytes.',
    publicationStarted, { conversationId: 'conv_1', turnId: 'turn_1',
      digest: 'a'.repeat(64) }),
  event(FileEventType.Uploaded, 'conversation',
    'The scan found no malware. The file was stored with any virus list warning.',
    fileUploadedDataSchema, { ...example, mime: 'text/plain', objectKey: 'silo/conv_1/file_1' }),
  event(FileEventType.Rejected, 'conversation', 'The scanner refused an infected upload.',
    fileRejectedDataSchema, { ...example, reason: 'infected' }),
  event(FileEventType.Delivered, 'conversation', 'The computer acknowledged a verified workspace file.',
    fileDeliveredDataSchema, {
      conversationId: 'conv_1', fileId: 'file_1', computerId: 'computer_1', sha256: example.sha256,
    }),
] as const;


/** Explain why an assistant could not publish a file from its turn. */
export const artifactRefusalSchema = z.enum([
  'unsupported_type', 'content_mismatch', 'macros', 'embedded_object', 'external_link',
  'encrypted', 'too_large', 'too_many_parts', 'invalid_file', 'unsafe_name', 'infected',
]);
const artifactId = z.string().regex(/^[a-f0-9]{64}$/u);

/** Check the reported files and allow a final refusal when the list is full. */
export const artifactListSchema = z.array(z.union([
  z.object({ id: artifactId, name: z.string().regex(/^[\w][\w .()-]{0,119}$/u),
    size: z.int().positive().max(20 * 1024 * 1024), sha256: artifactId }).strict(),
  z.object({ id: artifactId, reason: artifactRefusalSchema }).strict(),
])).max(17).refine(hasBoundedArtifactCount);

/** Permit a seventeenth entry only when it reports a refusal. */
function hasBoundedArtifactCount(files: object[])
{
  if (files.length <= 16)
    return true;
  const last = files[16];
  return last !== undefined && 'reason' in last;
}
