import type { ZodType } from 'zod';

/** Keep the checked result so assertions see the same fields as the receiver. */
export function socketInbox<Output, Input>(validator: ZodType<Output, Input>)
{
  const frames: Output[] = [];

  /** Refuse the entire message if its JSON or any required field is invalid. */
  function receive(bytes: Buffer): void
  {
    const frame = validator.parse(JSON.parse(bytes.toString()));
    frames.push(frame);
  }

  return { frames, receive };
}
