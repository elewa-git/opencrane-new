import type { EventEnvelope } from '@opencrane/events-envelope/types';

export interface AddonAppend {
  event: EventEnvelope;
  expectedSequence: number;
  reviewedTool?: { serverId: string; sequence: number } | undefined;
}
