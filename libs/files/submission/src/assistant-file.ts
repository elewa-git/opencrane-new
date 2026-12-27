/** @file Verify a file from an assistant turn before offering it in the conversation. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256Hex } from '@opencrane/events-digest';
import type { artifactListSchema } from '@opencrane/events-files';
import { DocumentRefusal, FileScanResult } from '@opencrane/events-files/names';
import { FileRefusal } from '@opencrane/files/refusals';
import { uploadFile } from './upload.ts';
import type { FileOptions, InspectedFileOptions } from './options.types.ts';

type Artifacts = ReturnType<typeof artifactListSchema.parse>;
type Artifact = Extract<Artifacts[number], { name: string }>;
export type ArtifactPublication = {
  files?: FileOptions;
  readArtifact?: (artifact: Artifact) => Promise<Buffer>;
};

/** Check the reported size and digest before submitting one file for this turn. */
async function publishArtifact(files: InspectedFileOptions, readArtifact: NonNullable<ArtifactPublication['readArtifact']>,
  memberId: string, conversationId: string, turnId: string, key: string,
  artifact: Artifacts[number], remaining: number) {
  const refused = { path: 'unavailable' };
  if ('reason' in artifact) return { ...refused, reason: artifact.reason };
  if (remaining < 0)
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
    if (!(error instanceof FileRefusal) || !error.reason) throw error;
    return { ...refused, reason: error.reason };
  }
}

export type { Artifact, Artifacts };
export { publishArtifact };
