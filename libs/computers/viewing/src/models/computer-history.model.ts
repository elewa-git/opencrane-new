/** @file Describe the few saved events that show whether a computer can be viewed. */
import type { StoredEvent } from '@opencrane/event-store/contract';

/** Keep only the events needed to check a computer again without reading its whole history. */
export interface ComputerState {
  /** Mark the last event read, so a later check can start from there. */
  checkpoint?: StoredEvent;
  /** Give the last lifecycle event, which shows whether the computer is ready. */
  latest?: StoredEvent;
  /** Give the last claim, which names the computer and its generation. */
  claim?: StoredEvent;
}
