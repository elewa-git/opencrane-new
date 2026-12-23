import { afterNextRender, ChangeDetectionStrategy, Component, type ElementRef, inject,
  Injector, input, signal, viewChild, type OnInit, type OnDestroy } from '@angular/core';
import { addonRequestInputSchema, addonDecisionInputSchema, addonRequestsSchema,
  type AddonRequestRow } from '@opencrane/protocol';

type ReviewedTool = { serverId: string; name: string };

@Component({
  selector: 'oc-addon-requests',
  templateUrl: './addon-requests.component.html',
  styleUrl: './addon-requests.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AddonRequests implements OnInit, OnDestroy {
  readonly admin = input(false);
  protected readonly rows = signal<AddonRequestRow[]>([]);
  protected readonly tools = signal<ReviewedTool[]>([]);
  protected readonly showForm = signal(false);
  protected readonly busy = signal(false);
  protected readonly suggestion = signal('');
  protected edited = false;
  protected readonly accessLost = signal(false);
  private readonly appName = viewChild<ElementRef<HTMLInputElement>>('appName');
  private readonly purpose = viewChild<ElementRef<HTMLTextAreaElement>>('purpose');
  private readonly injector = inject(Injector);
  protected readonly message = signal('');
  private readonly request = new AbortController();

  /** Read the current person’s requests or the administrator’s queue. */
  ngOnInit(): void {
    void this.load();
  }

  /** Cancel outstanding reads and writes when the panel closes. */
  ngOnDestroy(): void {
    this.request.abort();
  }

  /** Keep member requests separate from admin review and prevent overlapping submissions. */
  canRequest(): boolean {
    return !this.admin() && !this.busy() && !this.accessLost();
  }

  /** Prefill an app suggestion without overwriting a request the member has started editing. */
  prepareRequest(name: string): void {
    if (!this.canRequest()) return;
    if (this.edited) {
      if (!this.message()) {
        this.message.set('Your draft is still here. Finish or cancel it before starting another.');
      }
    } else {
      this.message.set('');
      this.suggestion.set(name);
      this.showForm.set(true);
    }
    afterNextRender(this.focusRequest.bind(this), { injector: this.injector });
  }

  /** Skip a prefilled name and put the cursor where the member can describe the task. */
  private focusRequest(): void {
    const field = this.appName()?.nativeElement;
    if (field && !field.value.trim()) field.focus();
    else this.purpose()?.nativeElement.focus();
  }

  /** Clear the previous message when opening or closing the request form. */
  protected toggleForm(): void {
    this.message.set('');
    if (this.showForm()) {
      this.closeForm();
    } else {
      this.showForm.set(true);
    }
  }

  /** Discard the suggestion and edited flag so the next request can start with a different app. */
  private closeForm(): void {
    this.suggestion.set('');
    this.edited = false;
    this.showForm.set(false);
  }

  /** Refresh the displayed list without submitting a change. */
  protected refresh(): void {
    void this.load();
  }

  /** Check the app name, purpose and optional link before sending a new request for review. */
  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement) || this.busy()) {
      return;
    }
    const form = event.target;
    const fields = new FormData(form);
    const link = fields.get('link');
    const raw = { requestId: crypto.randomUUID(), name: fields.get('name'),
      purpose: fields.get('purpose'), ...(link ? { link } : {}) };
    const parsed = addonRequestInputSchema.safeParse(raw);
    if (!parsed.success) {
      this.message.set('Enter a name, what you need it for, and an optional web link.');
      return;
    }
    if (await this.save('/api/my/addon-requests', parsed.data)) {
      this.closeForm();
    }
  }

  /** Check the proposed decision before sending it for the selected request. */
  protected async decide(row: AddonRequestRow, outcome: 'added' | 'declined', value: string) {
    const raw = outcome === 'added' ? { outcome, serverId: value } : { outcome, reason: value };
    const parsed = addonDecisionInputSchema.safeParse(raw);
    if (!parsed.success) {
      this.message.set('Choose a reviewed tool to mark Added, or give a short reason to decline.');
      return;
    }
    const path = `/api/org/addon-requests/${encodeURIComponent(row.requestId)}/decision`;
    if (await this.save(path, parsed.data)) {
      const remaining = [];
      for (const existing of this.rows()) {
        if (existing.requestId !== row.requestId) {
          remaining.push(existing);
        }
      }
      this.rows.set(remaining);
    }
  }

  /** Show when the person submitted the request. */
  protected requestedTime(row: AddonRequestRow): string {
    const requestedAt = new Date(row.requestedAt);
    return requestedAt.toLocaleString('en-GB');
  }

  /** Choose the personal list or the organisation queue for this panel. */
  private url(): string {
    return this.admin() ? '/api/org/addon-requests' : '/api/my/addon-requests';
  }

  /** Read the current list without reusing a cached response. */
  private async load(): Promise<void> {
    try {
      const options: RequestInit = { cache: 'no-store', signal: this.request.signal };
      const reply = await fetch(this.url(), options);
      if (this.refused(reply)) {
        return;
      }
      if (!reply.ok) {
        throw new Error('Request list unavailable');
      }
      const raw: unknown = await reply.json();
      if (this.request.signal.aborted) {
        return;
      }
      const result = addonRequestsSchema.parse(raw);
      const rows = [];
      for (const row of result.rows) {
        if (!this.admin() || row.decision === null) {
          rows.push(row);
        }
      }
      this.rows.set(rows);
      this.tools.set(result.tools);
    } catch (error) {
      this.failed(error, "We couldn't load add-on requests. Try Refresh requests.");
    }
  }

  /** Remove request details and stop outstanding reads when sign-in or permissions change. */
  private refused(reply: Response): boolean {
    if (reply.status !== 401 && reply.status !== 403) {
      return false;
    }
    this.accessLost.set(true);
    this.request.abort();
    this.rows.set([]);
    this.tools.set([]);
    this.closeForm();
    const message = this.admin()
      ? 'Access refused. An owner or admin must decide add-on requests.'
      : 'Access refused.';
    this.message.set(message);
    return true;
  }

  /** Keep one change in flight and check its result before refreshing. */
  private async save(path: string, data: unknown): Promise<boolean> {
    if (this.busy()) {
      return false;
    }
    this.busy.set(true);
    try {
      const options: RequestInit = { method: 'POST', signal: this.request.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) };
      const reply = await fetch(path, options);
      if (this.refused(reply)) {
        return false;
      }
      if (!reply.ok) {
        if (reply.status === 409) {
          this.message.set('This request or tool changed. Refresh requests before deciding.');
          return false;
        }
        throw new Error('Request save unconfirmed');
      }
      if (this.request.signal.aborted) {
        return false;
      }
      this.message.set('Saved. Refresh requests to see the latest outcome.');
      return true;
    } catch (error) {
      this.failed(error, 'Save unconfirmed. Refresh requests to check before sending again.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** Ignore cancellation and report the failure without exposing private details. */
  private failed(error: unknown, message: string): void {
    if (this.request.signal.aborted) {
      return;
    }
    const cause = error instanceof Error ? error.name : 'Unknown';
    console.warn('Add-on request operation failed', { cause });
    this.message.set(message);
  }
}
