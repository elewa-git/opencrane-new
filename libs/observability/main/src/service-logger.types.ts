/** @file Give services the same logger contract as the shared redacting logger factory. */
import type { createLogger } from './logger.ts';

/** Accept a configured service logger when an operation must report a failure to its caller. */
export type Logger = ReturnType<typeof createLogger>;
