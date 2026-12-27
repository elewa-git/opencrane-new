/** @file Check one upload and confirm the saved result before reporting it to Server. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256Hex as sha256Digest } from '@opencrane/events-digest';
import { maximumFileBytes } from '@opencrane/events-files';
import { DocumentRefusal, FileEventType, FileScanResult } from '@opencrane/events-files/names';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { chatHistory } from '@opencrane/conversations/commands';
import { fileCommand, ownConversation, verifySavedUpload } from './commands.ts';
import {
  FileDependency,
  FileRefusal,
  FileRefusalKind,
  FileUnavailable,
  isDependencyOutage,
} from '@opencrane/files/refusals';
import { inspectionReason } from '@opencrane/files-inspection/refusal';
import type { FileOptions, InspectedFileOptions, UploadInput } from './options.types.ts';
import type { ScanVerdict } from '@opencrane/files-scanning/types';

/** Report a fixed refusal reason without disclosing parser details. */
async function inspectUpload(options: InspectedFileOptions, name: string, bytes: Buffer)
{
  try {
    return await options.inspectFile(name, bytes);
  } catch (error) {
    const reason = error instanceof Error ? inspectionReason(error) : DocumentRefusal.InvalidFile;
    const details = { reason };
    throw new FileRefusal(FileRefusalKind.Unsupported, details);
  }
}

/** Look for a saved receipt before sending the file to the scanner again. */
export function findPreviousUpload(rows: StoredEvent[], fileId: string) {
  for (const row of rows) {
    if (row.event.id === `file-upload-${fileId}`) {
      return row;
    }
  }
  return undefined;
}

/** Keep the same public response for a new or repeated malware refusal. */
function infectedUpload(fileId: string) {
  return { status: FileScanResult.Infected, error: 'File rejected: malware detected', fileId };
}

/** Bind a retry key to the same member, conversation and silo. */
export function uploadIdentity(silo: string, conversationId: string, memberId: string, key: string) {
  const identity = JSON.stringify([silo, conversationId, memberId, key]);
  return sha256Digest(identity);
}

/** Inspect, scan and record one file, returning the original receipt on retry. */
export async function uploadFile(
  options: InspectedFileOptions,
  memberId: string,
  conversationId: string,
  input: UploadInput,
) {
  const { key, name, bytes, screenshot, turnId, checkAccess } = input;
  const { store, silo } = options;
  if (!bytes.length) {
    throw new FileRefusal(FileRefusalKind.InvalidRequest);
  }
  if (screenshot && !checkAccess) {
    throw new FileRefusal(FileRefusalKind.Conversation);
  }
  if (bytes.length > maximumFileBytes) {
    throw new FileRefusal(FileRefusalKind.TooLarge);
  }
  const mime = await inspectUpload(options, name, bytes);
  const sha256 = sha256Digest(bytes);
  const fileId = uploadIdentity(options.silo, conversationId, memberId, key);
  const data = {
    conversationId,
    fileId,
    uploadedBy: memberId,
    ...(turnId ? { turnId } : {}),
    name,
    size: bytes.length,
    sha256,
    ...(screenshot ? { screenshot } : {}),
  };
  const access = { uploading: true };
  const rows = screenshot
    ? await chatHistory(store, silo, conversationId)
    : await ownConversation(store, silo, conversationId, memberId, access);
  const previous = findPreviousUpload(rows, fileId);
  if (previous) {
    const saved = verifySavedUpload(previous, data);
    if (!saved) return infectedUpload(fileId);
    const warning = scanNotice(saved.scanWarning);
    const sequence = previous.sequence;
    return { status: AppendStatus.Appended, sequence, fileId, ...warning } as const;
  }
  const objectKey = `${options.silo}/${conversationId}/${fileId}/${sha256}`;
  const verdict = await scanUpload(options, bytes, { fileId, sha256 }, checkAccess);
  // Only a member attaching their own file can proceed with an overdue virus list.
  if (verdict === FileScanResult.Outdated && (turnId !== undefined || screenshot !== undefined)) {
    throw new FileUnavailable(FileDependency.Scanner);
  }
  const scanned = await storeScannedFile(options, { verdict, objectKey, bytes, mime });
  const { type, details } = scanned;
  const eventData = { ...data, ...details };
  const command = { silo, memberId, eventId: `file-upload-${fileId}`, type, value: eventData,
    ...(checkAccess ? { checkAccess } : {}) };
  const result = await fileCommand(store, command);
  return uploadedResult(result, fileId, verdict);
}

/** Recheck access before using the scanner result for exactly these bytes. */
async function scanUpload(options: FileOptions, bytes: Buffer,
  identity: { fileId: string; sha256: string }, checkAccess?: () => Promise<void>) {
  const binding = { silo: options.silo, fileId: identity.fileId };
  const validate = await options.scan(bytes, binding);
  await checkAccess?.();
  const verdict = await validate();
  if (sha256Digest(bytes) !== identity.sha256) {
    throw new FileUnavailable(FileDependency.Scanner);
  }
  return verdict;
}

/** Carry the same warning into the event and the upload receipt. */
function scanNotice(verdict: ScanVerdict | undefined) {
  if (verdict === FileScanResult.Outdated)
    return { scanWarning: verdict };
  return {};
}

/** Keep detected malware out of storage, even when the list needs an update. */
async function storeScannedFile(options: FileOptions,
  input: { verdict: ScanVerdict; objectKey: string; bytes: Buffer; mime: string }) {
  const { verdict, objectKey, bytes, mime } = input;
  if (verdict === FileScanResult.Infected) {
    return { type: FileEventType.Rejected, details: { reason: FileScanResult.Infected } };
  }
  const metadata = { 'Content-Type': mime };
  try {
    await options.objects.putObject('files', objectKey, bytes, bytes.length, metadata);
  } catch (error) {
    if (error instanceof Error && isDependencyOutage(error)) {
      const cause = { cause: error };
      throw new FileUnavailable(FileDependency.ObjectStore, cause);
    }
    throw error;
  }
  const details = { mime, objectKey, ...scanNotice(verdict) };
  return { type: FileEventType.Uploaded, details };
}

/** Report a warning only after the file event was saved. */
function uploadedResult(result: Awaited<ReturnType<typeof fileCommand>>, fileId: string, verdict: ScanVerdict) {
  if (result.status === AppendStatus.Unavailable) {
    if (result.cause instanceof FileRefusal) {
      throw result.cause;
    }
    throw new FileUnavailable(FileDependency.EventStore, result);
  }
  if (result.status === AppendStatus.Rejected) {
    throw new Error('File event rejected');
  }
  if (result.status === AppendStatus.Appended && verdict === FileScanResult.Infected) {
    return infectedUpload(fileId);
  }
  return { ...result, fileId };
}
