/** @file Publish the Computer’s completed files to the chat that requested them. */
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { DocumentRefusal, FileChangeType, FileEventType } from '@opencrane/events-files/names';
import { publishArtifact } from '@opencrane/files-submission/assistant-file';
import type { WebSocket, RawData } from 'ws';
import { z } from 'zod';
import { fileCommand, ownConversation, verifySavedUpload } from '@opencrane/files-submission/commands';
import { FileRefusal, FileRefusalKind } from '@opencrane/files/refusals';
import { findPreviousUpload, uploadIdentity } from '@opencrane/files-submission/upload';
import type {
  Artifact,
  ArtifactPublication,
  Artifacts,
  FileOptions,
} from '@opencrane/files-submission/options';
import { withInspection } from './inspection/upload.ts';

/** Resume only the files saved for this turn and this exact publication. */
export async function publishArtifacts(context: ArtifactPublication, memberId: string,
  conversationId: string, turnId: string, artifacts: Artifacts) {
  const { files, readArtifact } = context;
  if (!files || !readArtifact) throw new Error('Artifact publication unavailable');
  await bindPublication(files, memberId, conversationId, turnId, artifacts);
  const access = { uploading: true };
  const rows = await ownConversation(files.store, files.silo, conversationId, memberId, access);
  let remaining = 20 * 1024 * 1024;
  for (const artifact of artifacts) {
    const key = `artifact-${sha256HexOfJson([conversationId, turnId, artifact.id])}`;
    /** Skip the card if a previous attempt already saved it. */
    function alreadyPublished(row: typeof rows[number]) { return row.event.id === key; }
    // Count saved files too, so replay keeps the original turn allowance.
    if ('size' in artifact) remaining -= artifact.size;
    if (rows.some(alreadyPublished)) continue;
    const fileId = uploadIdentity(files.silo, conversationId, memberId, key);
    const previous = findPreviousUpload(rows, fileId);
    let resultData;
    if (previous?.event.type === FileEventType.Uploaded) {
      if ('reason' in artifact || remaining < 0) throw new FileRefusal(FileRefusalKind.ReusedId);
      const { name, size, sha256 } = artifact;
      const source = { conversationId, fileId, turnId, uploadedBy: memberId, name, size, sha256 };
      const file = verifySavedUpload(previous, source);
      if (!file) throw new FileRefusal(FileRefusalKind.ReusedId);
      resultData = { path: `uploads/${conversationId}/${file.fileId}/${file.name}`, reason: undefined };
    } else {
      const submission = withInspection(files);
      const report = {
        memberId,
        conversationId,
        turnId,
        key,
        artifact,
        remainingBytes: remaining,
      };
      resultData = await publishArtifact(submission, readArtifact, report);
    }
    const { path, reason } = resultData;
    const changeType = reason ? FileChangeType.Deleted : FileChangeType.Created;
    const data = { conversationId, turnId, path, changeType, ...(reason ? { reason } : {}) };
    const command = { silo: files.silo, memberId, eventId: key,
      type: FileEventType.Changed, value: data };
    const result = await fileCommand(files.store, command);
    if (result.status !== AppendStatus.Appended) {
      throw new Error('Artifact record unavailable');
    }
  }
}

/** Keep the original file list and byte allowance fixed across retries. */
async function bindPublication(files: FileOptions, memberId: string,
  conversationId: string, turnId: string, artifacts: Artifacts) {
  const key = `artifact-set-${sha256HexOfJson([conversationId, turnId])}`;
  const data = { conversationId, turnId, digest: sha256HexOfJson(artifacts) };
  // Save the set before any upload, so an interrupted report cannot replace its allowance.
  const command = { silo: files.silo, memberId, eventId: key,
    type: FileEventType.PublicationStarted, value: data };
  const result = await fileCommand(files.store, command);
  if (result.status !== AppendStatus.Appended) {
    throw new Error('Artifact set unavailable');
  }
}

const chunkSchema = z.object({ type: z.literal('artifact_chunk'), id: z.string(),
  offset: z.int().nonnegative(), chunk: z.string().max(44_000) }).strict();
/** Stop requesting chunks from the connected computer after one minute. */
export async function pullArtifact(socket: WebSocket, artifact: Artifact) {
  const chunks: Buffer[] = [];
  const deadline = performance.now() + 60_000;
  for (let offset = 0; offset < artifact.size;) {
    if (performance.now() > deadline) throw new Error('Artifact read timed out');
    const bytes = await pullChunk(socket, artifact.id, offset);
    if (!bytes.length || bytes.length > Math.min(32768, artifact.size - offset)) {
      throw new FileRefusal(FileRefusalKind.InvalidRequest, { reason: DocumentRefusal.InvalidFile });
    }
    chunks.push(bytes);
    offset += bytes.length;
  }
  return Buffer.concat(chunks);
}

/** Request the next part of this file over the existing WebSocket. */
function pullChunk(socket: WebSocket, id: string, offset: number): Promise<Buffer> {
  /** Listen for a matching reply and stop if the computer disconnects or takes too long. */
  function wait(resolve: (bytes: Buffer) => void, reject: (error: Error) => void) {
    const timeout = setTimeout(failed, 10_000);
    /** Remove the listeners and timeout before resolving or refusing this request. */
    function cleanup() {
      clearTimeout(timeout);
      socket.off('message', received);
      socket.off('close', failed);
    }
    /** Refuse a partial transfer when the next chunk cannot be retrieved. */
    function failed() { cleanup(); reject(new Error('Artifact read unavailable')); }
    /** Ignore replies for other files or offsets on the same socket. */
    function received(raw: RawData) {
      let bytes: Buffer;
      if (Buffer.isBuffer(raw)) bytes = raw;
      else if (Array.isArray(raw)) bytes = Buffer.concat(raw);
      else bytes = Buffer.from(raw);
      let value: unknown;
      try { value = JSON.parse(bytes.toString()) as unknown; }
      catch { failed(); return; }
      const result = chunkSchema.safeParse(value);
      if (!result.success || result.data.id !== id || result.data.offset !== offset) return;
      cleanup();
      resolve(Buffer.from(result.data.chunk, 'base64'));
    }
    socket.on('message', received);
    socket.once('close', failed);
    socket.send(JSON.stringify({ type: 'artifact_read', id, offset }));
  }
  return new Promise(wait);
}
