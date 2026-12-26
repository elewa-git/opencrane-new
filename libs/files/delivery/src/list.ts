import { fileUploadedDataSchema } from '@opencrane/events/file-events';
import { listFiles } from '@opencrane/projections/files';
import { FileRefusal } from '@opencrane/files-submission/refusals';
import { WrongSiloError } from '@opencrane/event-store/stream-summary';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';

export type FileListOptions = Pick<ChatOptions, 'store' | 'db' | 'silo'>;
type UploadProgress = {
  applied: string;
  projected: string;
  upload: string | null;
};

/** Wait for saved uploads without delaying the list for an unrelated chat message. */
export async function fileListApplying(options: FileListOptions, conversationId: string) {
  const deadline = performance.now() + 10_000;
  // Read both workers' positions and the matching uploads from one database snapshot.
  const progress = await options.db.query<UploadProgress>(
    `SELECT files.sequence AS applied, conversations.sequence AS projected,
      (SELECT max(position) FROM conversation_feed
        WHERE silo = $1 AND conversation_id = $2 AND type = 'file.uploaded'
          AND position > files.sequence AND position <= conversations.sequence) AS upload
      FROM projection_checkpoints files, projection_checkpoints conversations
      WHERE files.name = 'files' AND conversations.name = 'conversations'`,
    [options.silo, conversationId]);
  const row = progress.rows[0];
  if (!row) return true;
  const applied = Number(row.applied);
  const projected = Number(row.projected);
  if (!Number.isSafeInteger(applied) || applied < 0 ||
      !Number.isSafeInteger(projected) || projected < 0) {
    return true;
  }
  if (row.upload !== null) return true;

  // Skip history already covered by either worker. Only newer uploads can hold up this list.
  const checkedThrough = Math.max(applied, projected);
  const subject = `conversation-${conversationId}`;
  for await (const stored of options.store.readStream(subject, checkedThrough + 1, deadline)) {
    if (stored.event.silo !== options.silo) throw new WrongSiloError();
    if (stored.event.type === 'file.uploaded') return true;
  }
  return false;
}

/** Match the requested path to an upload saved in this chat since the caller joined. */
async function findFileAtPath(options: FileListOptions, conversationId: string, path: string,
  joinPosition: number) {
  const result = await options.db.query<{ position: string; data: unknown }>(
    `SELECT position, data FROM conversation_files WHERE silo = $1 AND conversation_id = $2
      AND position >= $3 ORDER BY position`, [options.silo, conversationId, joinPosition]);
  for (const row of result.rows) {
    const candidate = fileUploadedDataSchema.parse(row.data);
    if (path !== `uploads/${conversationId}/${candidate.fileId}/${candidate.name}`) continue;
    const saved = await options.store.readEvent(Number(row.position), performance.now() + 10_000);
    const file = fileUploadedDataSchema.parse(saved.event.data);
    if (saved.event.type !== 'file.uploaded' || saved.event.silo !== options.silo ||
        saved.event.subject !== `conversation-${conversationId}` ||
        file.conversationId !== conversationId || file.fileId !== candidate.fileId) {
      throw new FileRefusal('conversation_refused');
    }
    return file;
  }
  return undefined;
}

/** Show other participants only screenshots and refuse an empty selection for them. */
async function visibleFiles(options: FileListOptions, conversationId: string, memberId: string,
  joinPosition: number, createdBy: string) {
  const rows = await listFiles(options.db, options.silo, conversationId, joinPosition);
  if (createdBy === memberId) return rows;
  /** Keep screenshots available to other authorised participants. */
  function isScreenshot(file: (typeof rows)[number]) {
    return Boolean(file.screenshot);
  }
  const visible = rows.filter(isScreenshot);
  if (!visible.length) throw new FileRefusal('conversation_refused');
  return visible;
}

export { findFileAtPath, visibleFiles };
