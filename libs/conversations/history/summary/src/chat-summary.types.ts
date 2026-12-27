/** @file Describe the facts remembered about a conversation so that commands need not reread it. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { MessagePostedData } from '@opencrane/events-conversations-turns/messages.types';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';

type Creation = z.infer<typeof conversationCreatedDataSchema>;
type SharedChat = Extract<Creation, { contextKind: string }>;

/** A reader can inspect these fields before it knows whether this is an assistant session. */
type ChatCreation = Creation & Partial<Pick<SharedChat, 'assistantId' | 'contextKind'>>;

/** Keep the requester's identity and choices without retaining the message text. */
export type Message = Pick<MessagePostedData, 'authorId' | 'chatGptPlanRef'> & {
  /** Keep the requester's choice to run without memory, if they made one. */
  executionMode: MessagePostedData['executionMode'];
  /** Locate the message in the event log. */
  position: number;
};

/** Identify the most recent human message for reply and Stop checks. */
type HumanMessage = Pick<Message, 'authorId'> & { id: string };

/** Find the first saved position of a report after the computer reconnects. */
export type ComputerReports = {
  /** Give the computer's number for the latest saved report. */
  lastSequence: number;
  /** Find where each numbered report was saved. */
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
  /**
   * Give the latest position on the conversation's own stream. A later close elsewhere does not
   * count.
   */
  contentSequence: number;
  /** Find where each event ID was first saved, so a repeated command is recognised. */
  eventPositions: Map<string, number>;
  /** Estimate the memory used by the saved event IDs. */
  eventPositionBytes: number;
  /** Keep the creation, closing, Stop and turn ending events needed to stop work. */
  stopRows: StoredEvent[];
  /** Find each posted message by its ID, without its text. */
  messages: Map<string, Message>;
  /** List turns that completed, failed or reached a spending cap. */
  closedTurnIds: Set<string>;
  /** List turns ended by the cleanup that follows a close, not by a computer. */
  cleanupEndedTurnIds: Set<string>;
  /** Find the saved reports of each computer. */
  reports: Map<string, ComputerReports>;
  /** Count the saved report positions for the memory limit. */
  reportCount: number;
  /** Find the Memory facts given to each turn and whether they still apply. */
  memoryContexts: Map<string, MemoryContextState>;
  /** Explain why Memory evidence is unusable. Turns that ask for facts then fail. */
  memoryFailure: string | undefined;
};

/** Return only the requested turn and the report positions needed to resume it. */
export type ChatFacts = ConversationFacts & {
  /** Give the message that asked for this turn, if it was found. */
  message: Message | undefined;
  /** Show that this turn has already ended. */
  turnEnded: boolean;
  /** Show that cleanup ended the turn after the conversation closed. */
  cleanupEnded: boolean;
  /** Give the computer's latest saved report number, or zero. */
  lastReportSequence: number;
  /** Locate the requested report if it has already been saved. */
  reportPosition: number | undefined;
  /** Give the conversation position that the next event must follow. */
  sequence: number;
  /** Give the Memory facts recorded for this turn, if there are any. */
  memoryContext: MemoryContextState | undefined;
};
