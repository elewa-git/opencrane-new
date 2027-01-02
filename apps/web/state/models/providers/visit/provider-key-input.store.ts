/** @file Keep the first provider key separate from a proposed replacement. */
import { signal } from '@angular/core';

/** Clear typed secrets and their errors without exposing a writable signal to either page. */
export class ProviderKeyInputStore
{
  private readonly keyDraftValue = signal('');
  private readonly keyErrorValue = signal('');
  private readonly replaceProviderIdValue = signal<string | undefined>(undefined);
  private readonly replaceKeyDraftValue = signal('');
  private readonly replaceKeyErrorValue = signal('');
  private readonly replaceOpenValue = signal(false);

  /** Keep the initial key in the setup form only until it can be submitted. */
  readonly keyDraft = this.keyDraftValue.asReadonly();
  /** Explain why the initial key needs attention without displaying it. */
  readonly keyError = this.keyErrorValue.asReadonly();
  /** Limit a key replacement to the connection being reviewed. */
  readonly replaceProviderId = this.replaceProviderIdValue.asReadonly();
  /** Keep the proposed replacement out of the initial key field. */
  readonly replaceKeyDraft = this.replaceKeyDraftValue.asReadonly();
  /** Explain a replacement failure without disclosing the proposed key. */
  readonly replaceKeyError = this.replaceKeyErrorValue.asReadonly();
  /** Display the replacement form separately from setup. */
  readonly replaceOpen = this.replaceOpenValue.asReadonly();

  /** Close the form and forget its proposed key and provider. */
  finishReplacement(): void
  {
    this.replaceOpenValue.set(false);
    this.replaceKeyDraftValue.set('');
    this.replaceKeyErrorValue.set('');
    this.replaceProviderIdValue.set(undefined);
  }

  /** Start with a blank replacement field for the selected connection. */
  prepareReplacement(providerId: string): void
  {
    this.replaceProviderIdValue.set(providerId);
    this.replaceKeyDraftValue.set('');
    this.replaceKeyErrorValue.set('');
  }

  /** Clear the previous warning when the member changes a replacement key. */
  enterReplacement(key: string): void
  {
    this.replaceKeyDraftValue.set(key);
    this.replaceKeyErrorValue.set('');
  }

  /** Clear the previous warning when the member changes the initial key. */
  enterInitial(key: string): void
  {
    this.keyDraftValue.set(key);
    this.keyErrorValue.set('');
  }

  /** Forget the first key after submission or dismissal. */
  discardInitial(): void
  {
    this.keyDraftValue.set('');
  }

  /** Forget the replacement as soon as its submission is acknowledged. */
  discardReplacement(): void
  {
    this.replaceKeyDraftValue.set('');
  }

  /** Explain a problem with the initial key without displaying the key. */
  explainInitial(message: string): void
  {
    this.keyErrorValue.set(message);
  }

  /** Keep replacement errors out of the initial key form. */
  explainReplacement(message: string): void
  {
    this.replaceKeyErrorValue.set(message);
  }

  /** Present the replacement form once its opening button is known. */
  showReplacement(): void
  {
    this.replaceOpenValue.set(true);
  }

  /** Dismiss the form while the selection or receipt is still being checked. */
  hideReplacement(): void
  {
    this.replaceOpenValue.set(false);
  }

  /** Remove the replacement target when access ends. */
  forgetProvider(): void
  {
    this.replaceProviderIdValue.set(undefined);
  }
}
