/** @file Describe how a service sets its log level, destination and serialisers. */
import type pino from 'pino';

/** Accept a stream with a `write(line)` method so callers need no Pino dependency. */
export type LogDestination = pino.DestinationStream;

/** Configure the log output, detail and serialisation for a service. */
export interface CreateLoggerOptions
{
  /** Set the minimum level. Default to `LOG_LEVEL`, then `"info"`. */
  level?: string;
  /** Write records here. Use stdout by default. Tests can pass an in-memory stream. */
  destination?: LogDestination;
  /** Add Pino serialisers such as `req`. A supplied `err` serialiser replaces Pino's. */
  serializers?: Record<string, pino.SerializerFn>;
}
