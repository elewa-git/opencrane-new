/** @file Retry an attachment thumbnail without opening a new preview. */

import { computed, signal, type Signal } from '@angular/core';

/** Retry a broken thumbnail without changing the file or replacing its preview button. */
export class ThumbnailStore
{
  private readonly url: Signal<string>;
  private readonly failedValue = signal(false);
  private readonly attempt = signal(0);

  /** Offer a new attempt when the image cannot be displayed. */
  readonly failed = this.failedValue.asReadonly();
  /** Give a retry its own address while keeping the saved file path. */
  readonly source = computed(this.thumbnailPath.bind(this));

  /** Follow the current address for this card, including a later change of file. */
  constructor(url: Signal<string>)
  {
    this.url = url;
  }

  /** Offer a retry when the browser cannot display the image. */
  markFailed(): void
  {
    this.failedValue.set(true);
  }

  /** Give the next image request a fresh address. */
  retry(): void
  {
    this.failedValue.set(false);
    this.attempt.update(nextAttempt);
  }

  /** Leave the first request and missing thumbnails alone. */
  private thumbnailPath(): string
  {
    const source = this.url();
    if (!source || this.attempt() === 0)
      return source;
    return `${source}&attempt=${this.attempt()}`;
  }
}

/** Distinguish the next retry from the browser's cached request. */
function nextAttempt(previous: number): number
{
  return previous + 1;
}
