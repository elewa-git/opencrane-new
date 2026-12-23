import { Overlay } from '../../../ui/overlay';
import { JsonPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output, signal,
  type OnDestroy, type OnInit } from '@angular/core';
import { modelAccessGrantSchema, type ToolPolicy } from '@opencrane/protocol';
import { z } from 'zod';

const accessProjectionSchema = z.object({
  content: z.literal('current'),
  iam: z.literal('current'),
});

const audienceGrantSchema = modelAccessGrantSchema.extend({
  membershipStatus: z.enum(['joined', 'invited', 'departed', 'unknown']).nullable(),
  iam: z.literal('current'),
});

const accessSchema = z.object({
  serverId: z.string(),
  complete: z.boolean(),
  projection: accessProjectionSchema,
  grants: z.array(audienceGrantSchema),
});

@Component({
  selector: 'oc-initial-review-confirmation',
  imports: [JsonPipe, Overlay],
  templateUrl: './initial-review-confirmation.component.html',
  styleUrl: './initial-review-confirmation.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InitialReviewConfirmation implements OnInit, OnDestroy {
  readonly policy = input.required<ToolPolicy>();
  readonly name = input.required<string>();
  readonly enabled = input(false);
  readonly confirmed = output();
  readonly accessEnded = output<Response>();
  protected readonly audience = signal<z.infer<typeof accessSchema> | undefined>(undefined);
  protected readonly audienceMessage = signal('Loading saved audience…');
  protected readonly factsMessage = signal('Checking connection facts…');
  protected readonly confirming = signal(false);
  protected readonly acknowledged = signal(false);
  private readonly request = new AbortController();

  /** Request the proposed audience and the facts needed to review the first publication. */
  ngOnInit(): void {
    void this.read('access');
    void this.read('facts');
  }

  /** Stop both reads when the confirmation leaves the page. */
  ngOnDestroy(): void {
    this.request.abort();
  }

  /** Require a fresh acknowledgement each time the review opens. */
  protected open(): void {
    this.acknowledged.set(false);
    this.confirming.set(true);
  }

  /** Submit only an acknowledged review with the required audience information. */
  protected confirm(): void {
    const audienceComplete = this.audience()?.complete === true;
    const canConfirm = this.enabled() && audienceComplete && this.acknowledged();
    if (!canConfirm) {
      return;
    }
    this.confirming.set(false);
    this.confirmed.emit();
  }

  /** Check the saved access or facts for the server under review. */
  private async read(kind: 'access' | 'facts'): Promise<void> {
    const serverId = this.policy().serverId ?? '';
    try {
      const url = `/api/org/integrations/${encodeURIComponent(serverId)}/${kind}`;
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
        this.audience.set(undefined);
        this.accessEnded.emit(response);
        return;
      }
      if (!response.ok) {
        throw new Error('Read unavailable');
      }
      if (kind === 'facts') {
        this.factsMessage.set('Review this account mode and connection before publishing.');
        return;
      }
      await this.readAudience(response, serverId);
    } catch {
      if (this.request.signal.aborted) {
        return;
      }
      if (kind === 'access') {
        this.audienceMessage.set('Audience unavailable. Reload before publishing.');
      } else {
        this.factsMessage.set('Additional connection facts are unavailable.');
      }
    }
  }

  /** Ignore late replies and keep only a checked audience for confirmation. */
  private async readAudience(response: Response, serverId: string): Promise<void> {
    const raw: unknown = await response.json();
    if (this.request.signal.aborted) {
      return;
    }
    const audience = accessSchema.parse(raw);
    const sameServer = audience.serverId === serverId;
    if (!sameServer || !audience.complete) {
      throw new Error('Incomplete list');
    }
    this.audience.set(audience);
    this.audienceMessage.set('Saved audience. Publishing does not change these grants.');
  }
}
