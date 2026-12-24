/** @file Track a copy action only while the original message remains on screen. */

import { signal } from '@angular/core';
import { CopyOutcome, type CopyFeedback, type WriteText } from './reply-display.types';
import { untilAborted } from './cancellation/until-aborted';

/** Report a copy result only while the reply that requested it is visible. */
export class ReplyClipboardStore
{
  private readonly write: WriteText;
  private readonly lifetime = new AbortController();
  private readonly resultValue = signal<CopyFeedback | null>(null);

  /** Show the result beside the same code block that requested the copy. */
  readonly result = this.resultValue.asReadonly();

  /** Accept the browser operation without requesting clipboard permission yet. */
  constructor(write: WriteText)
  {
    this.write = write;
  }

  /** Ignore a late browser reply when the message has disappeared. */
  async copy(code: string, blockIndex?: number): Promise<void>
  {
    let text: CopyOutcome;
    try
    {
      const copying = this.write(code);
      await untilAborted(copying, this.lifetime.signal);
      text = CopyOutcome.Copied;
    }
    catch
    {
      text = CopyOutcome.Refused;
    }

    if (this.lifetime.signal.aborted)
      return;

    if (blockIndex === undefined)
    {
      this.resultValue.set({ text });
    }
    else
    {
      this.resultValue.set({ blockIndex, code, text });
    }
  }

  /** A new drawing starts with no copy announcement. */
  clear(): void
  {
    this.resultValue.set(null);
  }

  /** Stop waiting for the browser and release any retained block text. */
  destroy(): void
  {
    this.lifetime.abort();
    this.clear();
  }
}
