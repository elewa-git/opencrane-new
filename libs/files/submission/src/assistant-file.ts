/** @file Verify a file from an assistant turn before offering it in the conversation. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256Hex } from '@opencrane/events-digest';
import { DocumentRefusal, FileScanResult } from '@opencrane/events-files/names';
import { FileRefusal } from '@opencrane/files/refusals';
import { uploadFile } from './upload.ts';
import type {
  ArtifactPublication,
  ArtifactSubmission,
  InspectedFileOptions,
} from './options.types.ts';

/** Check the reported size and digest before submitting one file for this turn. */
export async function publishArtifact(
  files: InspectedFileOptions,
  readArtifact: NonNullable<ArtifactPublication['readArtifact']>,
  report: ArtifactSubmission,
)
{
  const { memberId, conversationId, turnId, key, artifact, remainingBytes } = report;
  const refused = { path: 'unavailable' };
  if ('reason' in artifact) {
    return { ...refused, reason: artifact.reason };
  }
  if (remainingBytes < 0)
    return { ...refused, reason: DocumentRefusal.TooLarge };
  try {
    const bytes = await readArtifact(artifact);
    if (bytes.length !== artifact.size || sha256Hex(bytes) !== artifact.sha256) {
      return { ...refused, reason: DocumentRefusal.InvalidFile };
    }
    const input = { key, name: artifact.name, bytes, turnId };
    const result = await uploadFile(files, memberId, conversationId, input);
    if (result.status === FileScanResult.Infected)
      return { ...refused, reason: FileScanResult.Infected };
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Artifact upload unavailable');
    }
    return { path: `uploads/${conversationId}/${result.fileId}/${artifact.name}`, reason: undefined };
  } catch (error) {
    if (!(error instanceof FileRefusal) || !error.reason) {
      throw error;
    }
    return { ...refused, reason: error.reason };
  }
}
