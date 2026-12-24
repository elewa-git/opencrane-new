import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store';
import type { conversationCreatedDataSchema } from '@opencrane/events';
import type { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import type { MemoryContextState } from '@opencrane/memory/turn-context';

type Creation = z.infer<typeof conversationCreatedDataSchema>;
type SharedChat = Extract<Creation, { contextKind: string }>;
type PostedMessage = z.infer<typeof messagePostedDataSchema>;

/** A reader can inspect these fields before it knows whether this is an assistant session. */
type ChatCreation = Creation & Partial<Pick<SharedChat, 'assistantId' | 'contextKind'>>;

/** Keep the requester's identity and choices without retaining the message text. */
export type Message = Pick<PostedMessage, 'authorId' | 'chatGptPlanRef'> & {
  executionMode: PostedMessage['executionMode'];
  position: number;
};

/** Identify the most recent human message for reply and Stop checks. */
type HumanMessage = Pick<Message, 'authorId'> & { id: string };

/** Find the first saved position of a report after the computer reconnects. */
export type ComputerReports = {
  lastSequence: number;
  positions: Map<number, number>;
};

/** Keep the original chat, its last human message and whether it has closed. */
type ConversationFacts = {
  conversationClosed: boolean;
  latestHuman?: HumanMessage | undefined;
  created: ChatCreation | undefined;
};

/** Track positions, completed turns and private inputs while replaying a conversation. */
export type ChatSummary = ConversationFacts & {
  contentSequence: number;
  eventPositions: Map<string, number>;
  eventPositionBytes: number;
  stopRows: StoredEvent[];
  messages: Map<string, Message>;
  closedTurnIds: Set<string>;
  cleanupEndedTurnIds: Set<string>;
  reports: Map<string, ComputerReports>;
  reportCount: number;
  memoryContexts: Map<string, MemoryContextState>;
  memoryFailure: string | undefined;
};

/** Return only the requested turn and the report positions needed to resume it. */
export type ChatFacts = ConversationFacts & {
  message: Message | undefined;
  turnEnded: boolean;
  cleanupEnded: boolean;
  lastReportSequence: number;
  reportPosition: number | undefined;
  sequence: number;
  memoryContext: MemoryContextState | undefined;
};
