/** @file Describe the read of saved routine events that a permission check needs. */
import type { EventStore } from '@opencrane/event-store/jetstream';

/** Need only stream reads, so a rebuild can supply its own history. */
export type History = Pick<EventStore, 'readStream'>;
