/** @file Give services the same logger contract as the shared redacting logger factory. */
import type pino from 'pino';

/** Accept a configured service logger when an operation must report a failure to its caller. */
export type Logger = pino.Logger;
