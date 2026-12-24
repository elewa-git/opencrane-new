/** @file Report the status and outcome of the current provider change. */
import { signal } from '@angular/core';
import { SetupProgress } from '../setup/provider-setup.types';

/** Announce the initial read before the screen can show the saved connections. */
const loadingProviders = 'Loading providers and models.';

/** Keep action notices distinct from the text announced as the registry refreshes. */
export class ProviderFeedbackStore
{
  private readonly busyValue = signal(false);
  private readonly liveStatusValue = signal(loadingProviders);
  private readonly commandReferenceValue = signal('');
  private readonly resultTextValue = signal('');
  private readonly resultKindValue = signal<SetupProgress>(SetupProgress.Checking);

  /** Block overlapping requests while a change is being submitted. */
  readonly busy = this.busyValue.asReadonly();
  /** Announce changes to the provider list and setup controls. */
  readonly liveStatus = this.liveStatusValue.asReadonly();
  /** Show which request the latest result belongs to. */
  readonly commandReference = this.commandReferenceValue.asReadonly();
  /** Explain the last confirmed result or why another check is needed. */
  readonly resultText = this.resultTextValue.asReadonly();
  /** Select the appropriate notice for the latest result. */
  readonly resultKind = this.resultKindValue.asReadonly();

  /** Clear the previous message and its command reference together. */
  clear(): void
  {
    this.resultTextValue.set('');
    this.commandReferenceValue.set('');
  }

  /** Display the outcome and its explanation together. */
  report(message: string, progress: SetupProgress): void
  {
    this.resultTextValue.set(message);
    this.resultKindValue.set(progress);
  }

  /** Read the latest status to people using assistive technology. */
  announce(message: string): void
  {
    this.liveStatusValue.set(message);
  }

  /** Change the message while keeping the current progress indicator. */
  explain(message: string): void
  {
    this.resultTextValue.set(message);
  }

  /** Mark a free check refused once the member has been told it was not recorded. */
  markRefused(): void
  {
    this.resultKindValue.set(SetupProgress.Refused);
  }

  /** Show the reference to check if the original request loses its reply. */
  track(reference: string): void
  {
    this.commandReferenceValue.set(reference);
  }

  /** Prevent a second submission while waiting for this reply. */
  begin(): void
  {
    this.busyValue.set(true);
  }

  /** Make controls available when the operation ends. */
  finish(): void
  {
    this.busyValue.set(false);
  }
}
