import { ChangeDetectionStrategy, Component, effect, HostListener, input, signal,
  type OnDestroy } from '@angular/core';
import { personalConnectionNeedsSchema, recordIdSchema } from '@opencrane/protocol';
import type { z } from 'zod';

@Component({
  selector: 'oc-personal-connection-notice',
  template: `@for (server of needs(); track server.serverId) {
    <div class="connection" role="status">
      @if (server.reason === 'assistant_not_allowed') {
        <p>This assistant can’t use your connection.</p>
      } @else if (server.reason === 'setup_required') {
        <p><strong>{{ server.name }}</strong>
          Your admin needs to finish setup before you can connect this app.</p>
      } @else {
        <p><strong>{{ server.name }}</strong>
          Connect your account to let this assistant use the tools you allow.</p>
      }
      <a [href]="toolsLink(server.serverId)" [attr.target]="hasDraft() ? '_blank' : null"
        rel="noopener noreferrer">
        @switch (server.reason) {
          @case ('assistant_not_allowed') { Change this in My tools }
          @case ('setup_required') { View in My tools }
          @default { Connect in My tools }
        }
        @if (hasDraft()) { <span class="sr-only"> (opens in a new tab)</span> }
      </a>
    </div>
  }`,
  styles: `.connection { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap;
      margin: .5rem 1rem; padding: 1rem; border: 1px solid var(--oc-border-default);
      border-radius: var(--oc-radius-card); background: var(--oc-surface-raised); }
    p { flex: 1 1 16rem; margin: 0; min-width: 0; overflow-wrap: anywhere;
      color: var(--oc-ink-muted); line-height: 1.5; }
    strong { display: block; color: var(--oc-ink-strong); font-size: 1.05rem; }
    a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px;
      border-radius: var(--oc-radius-button); color: var(--oc-on-strong);
      background: var(--oc-accent-active); text-decoration: none; font-weight: 600; }
    a:hover, a:focus-visible { background: var(--oc-accent-dark); text-decoration: underline; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalConnectionNotice implements OnDestroy {
  readonly assistantId = input.required<string>();
  readonly conversationId = input('');
  readonly hasDraft = input(false);
  protected readonly needs = signal<z.infer<typeof personalConnectionNeedsSchema>['rows']>([]);
  private request: AbortController | undefined;

  /** Follow the assistant selected in this workspace. */
  constructor() {
    effect(this.assistantChanged.bind(this));
  }

  /** Open the requested tool and include a validated route back to the current conversation. */
  protected toolsLink(serverId: string): string {
    const url = new URLSearchParams({ serverId });
    const chat = recordIdSchema.safeParse(this.conversationId());
    if (chat.success) url.set('conversation', chat.data);
    return '/account/tools?' + url.toString();
  }

  /** Clear the previous assistant’s notices before looking up the new one. */
  private assistantChanged(): void {
    const assistantId = this.assistantId();
    this.needs.set([]);
    void this.load(assistantId);
  }

  /** Check again when the member returns from My tools. */
  @HostListener('window:focus')
  protected refresh(): void {
    void this.load(this.assistantId());
  }

  /** Cancel the request and discard the previous member’s notices. */
  ngOnDestroy(): void {
    this.request?.abort();
    this.needs.set([]);
  }

  /** Cancel the earlier lookup so a different assistant’s connection needs cannot appear here. */
  private async load(assistantId: string): Promise<void> {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    try {
      const url = `/api/my/tools/needs?assistantId=${encodeURIComponent(assistantId)}`;
      const options: RequestInit = { cache: 'no-store', signal: request.signal };
      const response = await fetch(url, options);
      if (request.signal.aborted) {
        return;
      }
      if (!response.ok) {
        this.needs.set([]);
        return;
      }
      const raw: unknown = await response.json();
      if (request.signal.aborted) {
        return;
      }
      const needs = personalConnectionNeedsSchema.parse(raw);
      this.needs.set(needs.rows);
    } catch {
      // Keep the conversation open if its connection notice cannot be read.
      if (!request.signal.aborted) {
        this.needs.set([]);
      }
    }
  }
}
