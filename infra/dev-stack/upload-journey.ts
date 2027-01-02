import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isBridgeFailureReason } from '@opencrane/events-conversations-reports/failure-reasons';
import { createLogger } from '@opencrane/observability';
import { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { uploadPdf } from '../../tests/fixtures/files/src/upload-pdf.ts';

type UploadHeaders = { origin: string; cookie: string };
const logger = createLogger('upload-journey');

/** Check uploads and refusals through HTTP as well as through the browser. */
export async function uploadJourney(
  server: string, headers: UploadHeaders, conversationId: string,
) {
  const url = `${server}/api/conversations/${conversationId}/files`;
  const upload = (name: string, bytes: Buffer) => fetch(url, { method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream',
    'x-file-name': name, 'idempotency-key': randomUUID() }, body: new Uint8Array(bytes) });
  const clean = await upload('project.pdf', uploadPdf()); assert.equal(clean.status, 201);
  const { fileId } = await clean.json() as { fileId: string };
  const infected = await upload('eicar.txt', Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'));
  assert.equal(infected.status, 422); assert((await infected.text()).includes('malware detected'));
  const deadline = Date.now()+120_000;
  let textPath = '';
  while (!textPath) {
    const list = await fetch(url, { headers });
    if (list.status === 425) {
      await list.body?.cancel();
      assert(Date.now() < deadline, 'File list did not finish applying');
      await delay(100);
      continue;
    }
    assert.equal(list.status, 200);
    const { rows } = await list.json() as { rows: Array<{ fileId: string; status: string; textPath?: string }> };
    assert.equal(rows.length, 1, 'Infected bytes never appear in the list');
    textPath = rows.find(file => file.fileId === fileId && file.status === 'delivered')?.textPath ?? '';
    assert(Date.now() < deadline, 'Upload delivery timed out'); if (!textPath) await delay(100);
  }
  const id = randomUUID();
  const messagesUrl = `${server}/api/conversations/${conversationId}/messages`;
  const text = `UPLOAD_PDF_PROOF Read /workspace/${textPath} and tell me the project code.`;
  const response = await fetch(messagesUrl, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ id, text }),
  });
  assert.equal(response.status, 200);
  await waitForPdfAnswer(messagesUrl, headers, id, deadline);
  return {
    path: `/workspace/uploads/${conversationId}/${fileId}/project.pdf`,
    textPath: `/workspace/${textPath}`,
  };
}

/** Wait for this PDF turn within the deadline already used for delivery. */
async function waitForPdfAnswer(
  messagesUrl: string, headers: UploadHeaders, turnId: string, deadline: number,
) {
  while (true) {
    const result = await fetch(messagesUrl, { headers });
    if (result.status !== 200) {
      try {
        await result.body?.cancel();
      } catch {
        logger.warn({
          operation: 'cancel_pdf_history_body',
          category: 'response_stream_failure',
          status: result.status,
        }, 'Could not cancel PDF answer history body');
      }
      throw new Error(`PDF answer history returned HTTP ${result.status}`);
    }
    const rows = await readPdfHistory(result);
    if (hasCompletedPdfAnswer(rows, turnId)) return;
    assert(Date.now() < deadline, 'PDF answer timed out');
    await delay(100);
  }
}

/** Validate the history before checking the answer and keep malformed content out of errors. */
async function readPdfHistory(response: Response) {
  try {
    const payload: unknown = await response.json();
    const history = chatFeedSchema.safeParse(payload);
    if (history.success) return history.data.rows;
  } catch {
    logger.warn({
      operation: 'read_pdf_history',
      category: 'unreadable_history',
      status: response.status,
    }, 'Could not read PDF answer history');
  }
  throw new Error('Invalid PDF answer history');
}

/** Check both completion and the saved answer, and report terminal failures safely. */
function hasCompletedPdfAnswer(rows: ChatRow[], turnId: string) {
  let completed = false;
  let hasExpectedCode = false;

  for (const row of rows) {
    if (row.data.turnId !== turnId) continue;
    const { reason, text } = row.data;
    switch (row.type) {
      case 'agent.turn_failed': {
        const detail = isBridgeFailureReason(reason) ? ` (${reason})` : '';
        throw new Error(`PDF answer failed${detail}`);
      }
      case 'agent.turn_completed':
        completed = true;
        break;
      case 'agent.message_completed':
        if (text?.includes('Willow-47')) hasExpectedCode = true;
        break;
    }
  }

  if (completed) assert(hasExpectedCode, 'Completed PDF answer did not contain Willow-47');
  return completed;
}
