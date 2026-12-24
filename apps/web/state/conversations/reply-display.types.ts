/** Draw the completed source, with cancellation for private replies. */
export type RenderMermaid = (code: string, signal?: AbortSignal) => Promise<{ svg: string }>;

/** Show the copy result only next to the block whose text the member copied. */
export interface BlockFeedback
{
  blockIndex: number;
  code: string;
  text: CopyOutcome;
}

/** Leave the browser permission check with the visible copy button. */
export type WriteText = (value: string) => Promise<void>;

/** Announce the browser's answer without including the copied text. */
export const CopyOutcome = {
  Copied: 'Copied',
  Refused: 'Could not copy. Try again.',
} as const;

export type CopyOutcome = typeof CopyOutcome[keyof typeof CopyOutcome];

/** Diagrams have one button, so their feedback keeps no copy of the source. */
export type CopyFeedback = BlockFeedback | {
  text: CopyOutcome;
  blockIndex?: never;
  code?: never;
};
