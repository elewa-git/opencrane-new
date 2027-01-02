/** @file Describe the last access check for a chat command. */
import type { ChatWriteAction } from './write-check.ts';

/** Distinguish a retry from a request to save a new event. */
export type ChatWriteOperation = typeof ChatWriteAction[keyof typeof ChatWriteAction];

/** Refuse a stale request or return the deadline by which the writer must act. */
export type CheckBeforeChatWrite = (operation: ChatWriteOperation) => Promise<number>;
