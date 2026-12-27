/** @file Match the file list and requested paths to uploads in the member’s current chat. */
import { WrongSiloError } from '@opencrane/event-store/stream-summary';
import { fileUploadedDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import { FileRefusal, FileRefusalKind } from '@opencrane/files/refusals';
import { listFiles } from '@opencrane/projections/files';

import type { FileListOptions, UploadProgress, UploadRow } from './list.types.ts';

/** Limit a file list check or a lookup of the original upload to ten seconds. */
const fileReadTimeoutMs = 10_000;

/** Wait for saved uploads without delaying the list for an unrelated chat message. */
export async function fileListApplying(options: FileListOptions, conversationId: string)
{
  const deadline = performance.now() + fileReadTimeoutMs;
  // Read both workers' positions and the matching uploads from one database snapshot.
  const progress = await options.db.query<UploadProgress>(
    `SELECT files.sequence AS applied, conversations.sequence AS projected,
      (SELECT max(position) FROM conversation_feed
        WHERE silo = $1 AND conversation_id = $2 AND type = $3
          AND position > files.sequence AND position <= conversations.sequence) AS upload
      FROM projection_checkpoints files, projection_checkpoints conversations
      WHERE files.name = 'files' AND conversations.name = 'conversations'`,
    [options.silo, conversationId, FileEventType.Uploaded]);
  const row = progress.rows[0];
  if (!row)
    return true;

  const applied = Number(row.applied);
  const projected = Number(row.projected);
  if (!Number.isSafeInteger(applied) || applied < 0 ||
      !Number.isSafeInteger(projected) || projected < 0)
    return true;
  if (row.upload !== null)
    return true;

  // Skip history already covered by either worker. Only newer uploads can hold up this list.
  const checkedThrough = Math.max(applied, projected);
  const subject = `conversation-${conversationId}`;
  for await (const stored of options.store.readStream(subject, checkedThrough + 1, deadline))
  {
    if (stored.event.silo !== options.silo)
      throw new WrongSiloError();
    if (stored.event.type === FileEventType.Uploaded)
      return true;
  }
  return false;
}

/** Match the requested path to an upload saved in this chat since the caller joined. */
export async function findFileAtPath(options: FileListOptions, conversationId: string, path: string,
  joinPosition: number)
{
  const result = await options.db.query<UploadRow>(
    `SELECT position, data FROM conversation_files WHERE silo = $1 AND conversation_id = $2
      AND position >= $3 ORDER BY position`, [options.silo, conversationId, joinPosition]);
  for (const row of result.rows)
  {
    const candidate = fileUploadedDataSchema.parse(row.data);
    if (path !== `uploads/${conversationId}/${candidate.fileId}/${candidate.name}`)
      continue;

    const deadline = performance.now() + fileReadTimeoutMs;
    const saved = await options.store.readEvent(Number(row.position), deadline);
    const file = fileUploadedDataSchema.parse(saved.event.data);
    if (saved.event.type !== FileEventType.Uploaded || saved.event.silo !== options.silo ||
        saved.event.subject !== `conversation-${conversationId}` ||
        file.conversationId !== conversationId || file.fileId !== candidate.fileId)
      throw new FileRefusal(FileRefusalKind.Conversation);

    return file;
  }
  return undefined;
}

/** Show other participants only screenshots and refuse an empty selection for them. */
export async function visibleFiles(options: FileListOptions, conversationId: string, memberId: string,
  joinPosition: number, createdBy: string)
{
  const rows = await listFiles(options.db, options.silo, conversationId, joinPosition);
  if (createdBy === memberId)
    return rows;

  /** Keep screenshots available to other authorised participants. */
  function isScreenshot(file: (typeof rows)[number])
  {
    return Boolean(file.screenshot);
  }
  const visible = rows.filter(isScreenshot);
  if (!visible.length)
    throw new FileRefusal(FileRefusalKind.Conversation);
  return visible;
}
