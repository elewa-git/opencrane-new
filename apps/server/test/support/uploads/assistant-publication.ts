/** @file Build a Computer file report and identify the upload and chat card it must produce. */

import type { chatHistory } from '@opencrane/conversations-writes';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import { agentFileChangedDataSchema } from '@opencrane/events-files/changes';
import { parseEventByType } from '@opencrane/events/parse';
import { sha256Hex } from '@opencrane/events-digest';
import { FileEventType } from '@opencrane/events-files/names';

import { SharedEvent } from '../../conversations/examples.ts';

/** Give the scanner and disposable object store time to start on the shared test host. */
export const publicationTimeoutMs = 180_000;

/** Keep the expected card event independent of the Server publication code. */
const cardEvent = 'agent.file_changed';

/** Read the proposed card when a test needs to interrupt publication after file storage. */
export function publicationCard(command: AppendCommand)
{
  const parsed = parseEventByType(command.event);
  if (!parsed.success)
    throw new Error('Invalid event during file publication');
  if (parsed.event.type === cardEvent)
    return agentFileChangedDataSchema.parse(parsed.event.data);
  return undefined;
}

/** Expect a refusal card to explain the failure without a usable download path. */
export const unavailablePath = 'unavailable';

const reportName = 'report.txt';

type HistoryRow = Awaited<ReturnType<typeof chatHistory>>[number];

/** Fail a test if publishing an assistant file tries to open the desktop. */
export function unavailableDesktop(): Promise<never>
{
  return Promise.reject(new Error('Desktop unused'));
}

/** Bind a file to the exact bytes the Computer will return to Server. */
export function assistantArtifact(bytes: Buffer, name = reportName)
{
  return { id: 'a'.repeat(64), name, size: bytes.length, sha256: sha256Hex(bytes) };
}

/** Report the completed turn that first made the file available. */
export function completionReport(artifact: ReturnType<typeof assistantArtifact>)
{
  return {
    sequence: 1, previousSequence: 0, conversationId: 'chat',
    turnId: 'request', assistantId: 'assistant', type: SharedEvent.TurnCompleted,
    artifacts: [artifact],
  };
}

/** Find files that reached the object store and the conversation log. */
export function isUpload(row: HistoryRow)
{
  return row.event.type === FileEventType.Uploaded;
}

/** Find the visible file cards, including refusal notices. */
export function isCard(row: HistoryRow)
{
  return row.event.type === cardEvent;
}
