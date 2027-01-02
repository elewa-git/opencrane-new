/**
 * @file Read only the conversation events that matter to one turn.
 *
 * The database says where those events are, and the event log supplies them. This keeps permission
 * checks quick in long chats.
 */
import { caughtUpConversation } from './decision-conversation-catchup.ts';
import { outputReportTypes } from '@opencrane/authz-checks/access-changes';
import { decisionConversationPositions } from '@opencrane/projections-conversations-decisions';
import type { Query } from '@opencrane/projections/db';
import { readFirstEvent } from '@opencrane/event-store-reads-positions/first';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Name the turn being decided and the limits for reading its conversation. */
export type DecisionConversationRead = {
  /** Find the conversation that contains the turn. */
  conversationId: string;
  /** Keep the events that belong to this turn. */
  turnId: string;
  /** Stop reading at this point on the event store's clock. */
  deadline: number;
  /** Leave out events saved after this position. */
  head: number;
};

/** Read the events needed for one turn without replaying the whole conversation. */
export type DecisionConversationReader = (request: DecisionConversationRead) =>
  Promise<{
    /** Give the events that can affect this decision. */
    conversation: StoredEvent[];
    /** Give the last position checked, even when its event was left out. */
    sequence: number;
  }>;

const metadataTypes = [
  'conversation.created', 'conversation.closed', 'participant.added', 'participant.removed',
];
const latestTypes = ['message.posted', 'agent.turn_started'];

/** Use projection positions to read the events needed for one turn decision. */
export function decisionConversationReader(store: EventStore, db: Query,
  silo: string): DecisionConversationReader {
  /** Check each indexed event against the log before using it within the access deadline. */
  async function read(request: DecisionConversationRead) {
    // Translate the remaining budget because PostgreSQL deadlines use performance.now().
    const projectionStarted = performance.now();
    const remaining = request.deadline - store.clock.now();
    const lookup = {
      ...request,
      deadline: projectionStarted + remaining,
      silo,
      metadataTypes,
      latestTypes,
      ignoredTypes: outputReportTypes,
    };
    const indexed = await decisionConversationPositions(db, lookup);
    if (indexed.checkpointPosition > request.head) {
      const latest = await store.head(undefined, request.deadline);
      if (latest < indexed.checkpointPosition) {
        throw new Error('Conversation projection is beyond saved history');
      }
    }
    const conversation: StoredEvent[] = [];
    const subject = `conversation-${request.conversationId}`;
    // Read changes after the projection's saved position, including both close formats.
    const latest = await store.head(subject, request.deadline, true);
    const through = Math.min(latest, request.head);
    // Allow for positions in other streams. This bound also caps
    // the number of conversation events read inside the original access deadline.
    if (through - indexed.position > 64) {
      return caughtUpConversation(store, silo, request.conversationId, request.head, through);
    }
    for (const entry of indexed.rows) {
      const position = Number(entry.position);
      if (position > through) {
        throw new Error('Conversation projection is beyond saved history');
      }
      let row: StoredEvent;
      if (entry.type === 'conversation.created') {
        const creationRead = {
          silo,
          subject,
          position,
          type: 'conversation.created',
          deadline: request.deadline,
        };
        row = await readFirstEvent(store, creationRead);
      } else {
        row = await store.readEvent(position, request.deadline);
      }
      if (row.event.silo !== silo || row.event.id !== entry.event_id ||
          (row.event.subject !== subject &&
           row.event.subject !== `participation-${request.conversationId}`)) {
        throw new Error('Conversation projection does not match saved history');
      }
      conversation.push(row);
    }
    if (through > indexed.position) {
      const changes = store.readStream(subject, indexed.position + 1,
        request.deadline, true, through);
      for await (const row of changes) {
        if (row.event.silo !== silo) {
          throw new Error('Wrong silo');
        }
        conversation.push(row);
      }
    }
    // Keep the checked position even when the snapshot omits irrelevant output rows.
    return { conversation, sequence: through };
  }
  return read;
}
