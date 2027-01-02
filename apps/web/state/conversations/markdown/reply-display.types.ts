/** @file Describe the browser operations and feedback used by formatted replies. */

/** Draw the completed source, with cancellation for private replies. */
export type RenderMermaid = (code: string, signal?: AbortSignal) => Promise<{
  /** Return a drawing for the store to display as image data. */
  svg: string;
}>;

/** Show the copy result only next to the block whose text the member copied. */
interface BlockFeedback
{
  /** Identify the block whose copy button was used. */
  blockIndex: number;
  /** Suppress feedback when the block text has changed. */
  code: string;
  /** Show whether the copy succeeded. */
  text: CopyOutcome;
}

/** Leave the browser permission check with the visible copy button. */
export type WriteText = (value: string) => Promise<void>;

/** Announce the browser's answer without including the copied text. */
export const CopyOutcome = {
  /** The browser accepted the supplied text. */
  Copied: 'Copied',
  /** The person can try copying again. */
  Refused: 'Could not copy. Try again.',
} as const;

/** Give the screen a message that cannot expose the copied text. */
export type CopyOutcome = typeof CopyOutcome[keyof typeof CopyOutcome];

/** Diagrams have one button, so their feedback keeps no copy of the source. */
export type CopyFeedback = BlockFeedback | {
  /** Show whether the copy succeeded. */
  text: CopyOutcome;
  /** A single diagram has no numbered code blocks. */
  blockIndex?: never;
  /** Retain no private diagram source in the feedback. */
  code?: never;
};
