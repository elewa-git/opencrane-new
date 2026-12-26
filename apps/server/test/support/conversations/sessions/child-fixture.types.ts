/** @file Select the saved history needed to open a side conversation in a test. */

/** Control whether the original message can be found in the parent chat. */
export interface ChildSessionOptions
{
  /** Save the parent message and use its actual position as the child's origin. */
  parentSource?: boolean;
}
