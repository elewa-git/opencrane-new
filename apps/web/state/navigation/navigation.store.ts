import { signal } from '@angular/core';

export class NavigationStore {
  private readonly pagesValue = signal([0]);
  readonly pages = this.pagesValue.asReadonly();

  /** Give Angular a new key so it discards the previous page and its private replies. */
  changePage(): void {
    const nextPage = (this.pages()[0] ?? 0) + 1;
    this.pagesValue.set([nextPage]);
  }
}
