import type { AppendEventOptions } from '@opencrane/event-store/testing';
import type { JSONType } from 'zod';

/** Keep membership, group and grant fixtures within the JSON objects the event log can save. */
export interface ModelAccessEventOptions extends Pick<AppendEventOptions, 'silo' | 'subject' | 'type'>
{
  data: Record<string, JSONType>;
}
