/** @file Check the message type before Server chooses the operation that checks the other fields. */
import { z } from 'zod';
import type { ComputerFrame } from './computer-frame.types.ts';

/** Match a received report to its reply by the Computer journal sequence. */
export const acknowledgementFrame = 'ack';

/** Interrupt the matching turn on the Computer that received it. */
export const stopFrame = 'stop';

/** Check the type without copying the message or removing unexpected fields. */
function hasFrameType<Value>(value: Value): value is Value & ComputerFrame
{
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;

  return 'type' in value && typeof value.type === 'string';
}

/** Leave the original message intact for the strict report and receipt validators. */
export const computerFrameSchema = z.custom<ComputerFrame>(hasFrameType);
