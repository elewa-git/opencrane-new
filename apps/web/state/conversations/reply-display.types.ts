/** Draw the completed source, with cancellation for private replies. */
export type RenderMermaid = (code: string, signal?: AbortSignal) => Promise<{ svg: string }>;

/** Show the copy result only next to the block whose text the member copied. */
export interface BlockFeedback
{
  blockIndex: number;
  code: string;
  text: string;
}
