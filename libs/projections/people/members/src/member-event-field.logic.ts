/** @file Read a required text field from a saved member event. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Stop replay when a member event lacks a field that its rules need. */
export function field(data: EventEnvelope['data'], name: string): string
{
  if (typeof data !== "object" || data === null || !(name in data)) {
    throw new Error("Missing member field");
  }
  const value = data[name];
  if (typeof value !== "string") {
    throw new Error("Invalid member field");
  }
  return value;
}
