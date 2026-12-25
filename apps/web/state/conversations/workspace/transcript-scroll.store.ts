/** @file Remember where the member was reading when the workspace asked for earlier messages. */

import type { TranscriptPosition } from './workspace.types';

/** Track the displayed content and the single older page that may still change its position. */
export class TranscriptScrollStore
{
  private previousContent = '';
  private position: TranscriptPosition | undefined;

  /** Expose the current position for a render without giving it to the next conversation. */
  get pending(): TranscriptPosition | undefined
  {
    return this.position;
  }

  /** Leave the reader in place when a render has not changed the transcript. */
  contentChanged(content: string): boolean
  {
    if (content === this.previousContent)
      return false;
    this.previousContent = content;
    return true;
  }

  /** Give each page request its own position, even at the same offset in the same chat. */
  remember(conversationId: string, height: number, top: number): TranscriptPosition
  {
    const position = { height, top, conversationId };
    this.position = position;
    return position;
  }

  /** Allow only the request that saved this position to discard or restore it, and only once. */
  release(position: TranscriptPosition): boolean
  {
    if (this.position !== position)
      return false;
    this.position = undefined;
    return true;
  }
}
