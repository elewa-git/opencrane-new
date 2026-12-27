/** @file Check incoming WebSocket messages with the validator supplied by each Server test. */

import { z, type ZodType } from 'zod';

/** Check the message bytes and binary flag supplied by the WebSocket listener. */
export const socketMessage = z.tuple([z.instanceof(Buffer), z.boolean()]);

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
