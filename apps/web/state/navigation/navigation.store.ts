/** @file Make Angular rebuild the whole page when the address changes. */
import { signal } from '@angular/core';

/** Hold one key for the current page, so data from the previous page cannot stay on screen. */
export class NavigationStore {
  private readonly pagesValue = signal([0]);
  /** Let the template repeat over a single key that changes with each page. */
  readonly pages = this.pagesValue.asReadonly();

  /** Give Angular a new key so it discards the previous page and its private replies. */
  changePage(): void {
    const nextPage = (this.pages()[0] ?? 0) + 1;
    this.pagesValue.set([nextPage]);
  }
}
