import { fileUploadedDataSchema, fileDeliveredDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';
import type { z } from 'zod';
import type { Projection } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';

type FileRow = {
  data: unknown;
  status: string;
  delivery_outcome: string | null;
};

type FileView = Omit<z.infer<typeof fileUploadedDataSchema>, 'objectKey'> & {
  status: string;
  deliveryOutcome?: string;
  path: string;
  textPath?: string;
};

export const files: Projection = {
  name: 'files',
  async create(db) { await db.query(`CREATE TABLE IF NOT EXISTS conversation_files (
    silo TEXT NOT NULL, conversation_id TEXT NOT NULL, file_id TEXT NOT NULL,
    position BIGINT NOT NULL, data JSONB NOT NULL, status TEXT NOT NULL,
    PRIMARY KEY (silo, conversation_id, file_id))`);
    await db.query('ALTER TABLE conversation_files ADD COLUMN IF NOT EXISTS delivery_outcome TEXT'); },
  async drop(db) { await db.query('DROP TABLE IF EXISTS conversation_files'); },
  /** Index the uploaded file and record its delivery outcome when the receipt arrives. */
  async apply(db, event, position) {
    if (event.type === FileEventType.Uploaded) {
      const data = fileUploadedDataSchema.parse(event.data);
      await db.query('INSERT INTO conversation_files (silo, conversation_id, file_id, position, data, status) VALUES ($1,$2,$3,$4,$5,$6)',
        [event.silo, data.conversationId, data.fileId, position, JSON.stringify(data), 'uploaded']);
    }
    if (event.type === FileEventType.Delivered) {
      const data = fileDeliveredDataSchema.parse(event.data);
      await db.query('UPDATE conversation_files SET status = $4, delivery_outcome = $5 WHERE silo = $1 AND conversation_id = $2 AND file_id = $3',
        [event.silo, data.conversationId, data.fileId, 'delivered', data.outcome ?? 'saved']);
    }
  },
};
function toFileView(row: FileRow): FileView {
  const { objectKey: _objectKey, ...data } = fileUploadedDataSchema.parse(row.data);
  // Keep the storage key private because a client could use it to reach stored bytes directly.
  const view: FileView = {
    ...data,
    status: row.status,
    path: `uploads/${data.conversationId}/${data.fileId}/${data.name}`,
  };

  if (row.delivery_outcome) {
    const deliveryOutcome = row.delivery_outcome;
    view.deliveryOutcome = deliveryOutcome;
  }

  if (data.mime === 'application/pdf') {
    const textPath = `uploads/${data.conversationId}/${data.fileId}/${data.name}.md`;
    view.textPath = textPath;
  }

  return view;
}

export async function listFiles(
  db: Query,
  silo: string,
  conversationId: string,
  joinPosition = 0,
): Promise<FileView[]> {
  const result = await db.query<FileRow>(
    'SELECT data, status, delivery_outcome FROM conversation_files WHERE silo = $1 AND conversation_id = $2 AND position >= $3 ORDER BY position', [silo, conversationId, joinPosition]);
  return result.rows.map(toFileView);
}
