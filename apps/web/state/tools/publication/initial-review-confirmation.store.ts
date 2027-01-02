/** @file Prepare the final checks before publishing an integration for the first time. */

import { signal, type Signal } from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import {
  initialReviewAudienceSchema,
} from '@opencrane/protocol-tools-access';
import type { InitialReviewAudience } from '@opencrane/protocol-tools-access/types';
import { integrationServerUrl } from '../register-address';
import { ReviewPart } from './initial-review.types';

const missingServerId = '';

/** Tie acknowledgement to the reviewed policy and its saved audience. */
export class InitialReviewConfirmationStore
{
  private readonly audienceValue = signal<InitialReviewAudience | undefined>(undefined);
  private readonly audienceMessageValue = signal('Loading saved audience…');
  private readonly factsMessageValue = signal('Checking connection facts…');
  private readonly confirmingValue = signal(false);
  private readonly acknowledgedValue = signal(false);

  /** Show who would gain access if the administrator publishes these rules. */
  readonly audience = this.audienceValue.asReadonly();
  /** Report progress or a failure when checking the saved audience. */
  readonly audienceMessage = this.audienceMessageValue.asReadonly();
  /** Describe whether the connection facts could be checked. */
  readonly factsMessage = this.factsMessageValue.asReadonly();
  /** Show the confirmation while the administrator reviews the proposed access. */
  readonly confirming = this.confirmingValue.asReadonly();
  /** Record explicit acknowledgement for this review only. */
  readonly acknowledged = this.acknowledgedValue.asReadonly();
  private readonly request = new AbortController();

  private readonly policy: Signal<ToolPolicy>;
  private readonly enabled: Signal<boolean>;
  private readonly confirmed: () => void;
  private readonly accessEnded: (response: Response) => void;

  /** Confirm only the policy and audience still shown by the current page. */
  constructor(policy: Signal<ToolPolicy>, enabled: Signal<boolean>,
    confirmed: () => void, accessEnded: (response: Response) => void)
  {
    this.policy = policy;
    this.enabled = enabled;
    this.confirmed = confirmed;
    this.accessEnded = accessEnded;
  }

  /** Keep the check box tied to the current confirmation. */
  acknowledge(value: boolean): void
  {
    this.acknowledgedValue.set(value);
  }

  /** Dismiss the confirmation without publishing. */
  cancel(): void
  {
    this.confirmingValue.set(false);
  }

  /** Request the proposed audience and the facts needed to review the first publication. */
  start(): void
  {
    void this.read(ReviewPart.Access);
    void this.read(ReviewPart.Facts);
  }

  /** Stop both reads when the confirmation leaves the page. */
  close(): void
  {
    this.request.abort();
  }

  /** Require a fresh acknowledgement each time the review opens. */
  open(): void
  {
    this.acknowledgedValue.set(false);
    this.confirmingValue.set(true);
  }

  /** Submit only an acknowledged review with the required audience information. */
  confirm(): void
  {
    const audienceComplete = this.audience()?.complete === true;
    const canConfirm = this.enabled() && audienceComplete && this.acknowledged();
    if (!canConfirm) {
      return;
    }
    this.confirmingValue.set(false);
    this.confirmed();
  }

  /** Check the saved access or facts for the server under review. */
  private async read(kind: ReviewPart): Promise<void>
  {
    const serverId = this.policy().serverId ?? missingServerId;
    try {
      const url = `${integrationServerUrl(serverId)}/${kind}`;
      const options = {
        signal: this.request.signal,
        headers: { accept: 'application/json' },
      };
      const response = await fetch(url, options);
      if (this.request.signal.aborted) {
        return;
      }
      if (response.status === 401 || response.status === 403) {
        this.request.abort();
        this.audienceValue.set(undefined);
        this.accessEnded(response);
        return;
      }
      if (!response.ok) {
        throw new Error('Read unavailable');
      }
      if (kind === ReviewPart.Facts) {
        this.factsMessageValue.set('Review this account mode and connection before publishing.');
        return;
      }
      await this.readAudience(response, serverId);
    } catch {
      if (this.request.signal.aborted) {
        return;
      }
      if (kind === ReviewPart.Access) {
        this.audienceMessageValue.set('Audience unavailable. Reload before publishing.');
      } else {
        this.factsMessageValue.set('Additional connection facts are unavailable.');
      }
    }
  }

  /** Ignore late replies and keep only a checked audience for confirmation. */
  private async readAudience(response: Response, serverId: string): Promise<void>
  {
    const audience = initialReviewAudienceSchema.parse(await response.json());
    if (this.request.signal.aborted) {
      return;
    }
    const sameServer = audience.serverId === serverId;
    if (!sameServer || !audience.complete) {
      throw new Error('Incomplete list');
    }
    this.audienceValue.set(audience);
    this.audienceMessageValue.set('Saved audience. Publishing does not change these grants.');
  }
}
