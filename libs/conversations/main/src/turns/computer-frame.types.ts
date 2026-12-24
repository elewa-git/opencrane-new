/** @file Describe the field Server can use to route a message from a computer. */

/** Only the message type is known until the receiving operation checks its own fields. */
export interface ComputerFrame
{
  /** Select the receipt or report validator without granting permission. */
  readonly type: string;
}
