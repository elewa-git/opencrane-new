import { sha256Hex } from '@opencrane/events-digest';
import { artifactListSchema } from '@opencrane/events/file-events';
import { FileRefusal } from './refusals.ts';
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
  if (remaining < 0) return { ...refused, reason: 'too_large' };
  try {
    const bytes = await readArtifact(artifact);
    if (bytes.length !== artifact.size || sha256Hex(bytes) !== artifact.sha256) {
      return { ...refused, reason: 'invalid_file' };
    }
    const input = { key, name: artifact.name, bytes, turnId };
    const result = await uploadFile(files, memberId, conversationId, input);
    if (result.status === 'infected') return { ...refused, reason: 'infected' };
    if (result.status !== 'appended') throw new Error('Artifact upload unavailable');
    return { path: `uploads/${conversationId}/${result.fileId}/${artifact.name}`, reason: undefined };
  } catch (error) {
    if (!(error instanceof FileRefusal) || !error.reason) throw error;
    return { ...refused, reason: error.reason };
  }
}

export type { Artifact, Artifacts };
export { publishArtifact };
