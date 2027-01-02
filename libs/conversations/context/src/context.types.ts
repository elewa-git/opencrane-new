/** @file Describe the exchanges a new turn can use and the saved reports behind them. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Mark an unfinished exchange without forwarding any of its text. */
export const incompleteExchange = 'not_completed';

/** Keep the selected request and its available completed replies in their original order. */
type CompletedExchange = {
  /** Use the time of the member's request. */
  at: string;
  /** Include the request after checking its author and the conversation. */
  member: string;
  /** Keep each available reply as a separate piece of text. */
  assistant: string[];
};

/** Preserve the time of an incomplete exchange without sending its text. */
type UnfinishedExchange = {
  /** Use the original message time even when no reply arrived. */
  at: string;
  /** Tell the next turn that a finished answer is unavailable. */
  outcome: typeof incompleteExchange;
};

/** Give the assistant either the checked exchange or its incomplete outcome. */
export type Exchange = CompletedExchange | UnfinishedExchange;

/** Count eligible exchanges separately from the text that fits the byte limit. */
export type ConversationContext = {
  /** Return the newest exchanges that fit, in chronological order. */
  exchanges: Exchange[];
  /** Count earlier exchanges that did not fit. */
  omittedExchanges: number;
};

/** Match a request to its saved reports before reading their text. */
export type Turn = {
  /** Identify the member's request and its original time. */
  message: StoredEvent;
  /** Retain available reply events until the outcome is known. */
  replies: StoredEvent[];
  /** Record whether the turn reached completion. */
  completed: boolean;
  /** Exclude the exchange text if the reader found a gap or interruption. */
  lost: boolean;
};
