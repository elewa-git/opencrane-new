/** @file Check incoming WebSocket messages with the validator supplied by each Server test. */

import type { ZodType } from 'zod';

/** Validate the payload before the listener records or acknowledges a message. */
export function readSocketMessage<Output, Input>(
  bytes: Buffer, validator: ZodType<Output, Input>,
): Output
{
  const text = bytes.toString();
  return validator.parse(JSON.parse(text));
}

/** Keep the checked result so assertions see the same fields as the receiver. */
export function socketInbox<Output, Input>(validator: ZodType<Output, Input>)
{
  const frames: Output[] = [];

  /** Refuse the entire message if its JSON or any required field is invalid. */
  function receive(bytes: Buffer): void
  {
    const frame = readSocketMessage(bytes, validator);
    frames.push(frame);
  }

  return { frames, receive };
}
