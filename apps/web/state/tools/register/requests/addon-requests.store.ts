/** @file Track requests for new tools from submission through the administrator’s decision. */

import { signal, type Signal } from '@angular/core';
import {
  addonRequestInputSchema,
  addonDecisionInputSchema,
  addonRequestsSchema,
} from '@opencrane/protocol/addon-requests';
import type {
  AddonDecisionInput,
  AddonRequestInput,
  AddonRequestRow,
  AddonRequests,
} from '@opencrane/protocol/addon-requests/types';
import { AddonOutcome } from './addon-decision.types';

const queueUrl = '/api/org/addon-requests';
const memberUrl = '/api/my/addon-requests';
const adminRefusal = 'Access refused. An owner or admin must decide add-on requests.';
const memberRefusal = 'Access refused.';
const missingCause = 'Unknown';

/** Keep a member’s own requests separate from the organisation’s review queue. */
export class AddonRequestsStore
{
  private readonly request = new AbortController();
  private readonly edited = signal(false);
  private readonly admin: Signal<boolean>;
  private readonly focusRequest: () => void;
  private readonly rowsValue = signal<AddonRequestRow[]>([]);
  private readonly toolsValue = signal<AddonRequests['tools']>([]);
  private readonly showFormValue = signal(false);
  private readonly busyValue = signal(false);
  private readonly suggestionValue = signal('');
  private readonly accessLostValue = signal(false);
  private readonly messageValue = signal('');

  /** List the requests the current role may see. */
  readonly rows = this.rowsValue.asReadonly();
  /** Offer the reviewed tools an administrator can link to a request. */
  readonly tools = this.toolsValue.asReadonly();
  /** Show the form while a member prepares a request. */
  readonly showForm = this.showFormValue.asReadonly();
  /** Prevent duplicate submissions while a request is in progress. */
  readonly busy = this.busyValue.asReadonly();
  /** Prefill the app selected from the member’s shortcuts. */
  readonly suggestion = this.suggestionValue.asReadonly();
  /** Hide the queue after a refusal removes access. */
  readonly accessLost = this.accessLostValue.asReadonly();
  /** Explain the current request or the result of the last action. */
  readonly message = this.messageValue.asReadonly();

  /** Read the current role and let the form choose where to put focus. */
  constructor(admin: Signal<boolean>, focusRequest: () => void)
  {
    this.admin = admin;
    this.focusRequest = focusRequest;
  }

  /** Keep a future suggestion from overwriting the member’s own draft. */
  markEdited(): void
  {
    this.edited.set(true);
  }

  /** Cancel outstanding reads and writes when the panel closes. */
  close(): void
  {
    this.request.abort();
  }

  /** Keep member requests separate from admin review and prevent overlapping submissions. */
  canRequest(): boolean
  {
    return !this.admin() && !this.busy() && !this.accessLost();
  }

  /** Prefill an app suggestion without overwriting a request the member has started editing. */
  prepareRequest(name: string): void
  {
    if (!this.canRequest())
      return;
    if (this.edited()) {
      if (!this.message()) {
        this.messageValue.set('Your draft is still here. Finish or cancel it before starting another.');
      }
    } else {
      this.messageValue.set('');
      this.suggestionValue.set(name);
      this.showFormValue.set(true);
    }
    this.focusRequest();
  }

  /** Clear the previous message when opening or closing the request form. */
  toggleForm(): void
  {
    this.messageValue.set('');
    if (this.showForm()) {
      this.closeForm();
    } else {
      this.showFormValue.set(true);
    }
  }

  /** Discard the suggestion and edited flag so the next request can start with a different app. */
  private closeForm(): void
  {
    this.suggestionValue.set('');
    this.edited.set(false);
    this.showFormValue.set(false);
  }

  /** Refresh the displayed list without submitting a change. */
  refresh(): void
  {
    void this.load();
  }

  /** Check the app name, purpose and optional link before sending a new request for review. */
  async submit(fields: FormData): Promise<void>
  {
    const link = fields.get('link');
    const raw = { requestId: crypto.randomUUID(), name: fields.get('name'),
      purpose: fields.get('purpose'), ...(link ? { link } : {}) };
    const parsed = addonRequestInputSchema.safeParse(raw);
    if (!parsed.success) {
      this.messageValue.set('Enter a name, what you need it for, and an optional web link.');
      return;
    }
    if (await this.save(memberUrl, parsed.data)) {
      this.closeForm();
    }
  }

  /** Check the proposed decision before sending it for the selected request. */
  async decide(row: AddonRequestRow, outcome: AddonOutcome, value: string)
  {
    const raw = outcome === AddonOutcome.Added ? { outcome, serverId: value } : { outcome, reason: value };
    const parsed = addonDecisionInputSchema.safeParse(raw);
    if (!parsed.success) {
      this.messageValue.set('Choose a reviewed tool to mark Added, or give a short reason to decline.');
      return;
    }
    const path = `${queueUrl}/${encodeURIComponent(row.requestId)}/decision`;
    if (await this.save(path, parsed.data)) {
      const remaining: AddonRequestRow[] = [];
      for (const existing of this.rows()) {
        if (existing.requestId !== row.requestId) {
          remaining.push(existing);
        }
      }
      this.rowsValue.set(remaining);
    }
  }

  /** Choose the personal list or the organisation queue for this panel. */
  private url(): string
  {
    return this.admin() ? queueUrl : memberUrl;
  }

  /** Read the current list without reusing a cached response. */
  async load(): Promise<void>
  {
    try {
      const options: RequestInit = { cache: 'no-store', signal: this.request.signal };
      const reply = await fetch(this.url(), options);
      if (this.refused(reply)) {
        return;
      }
      if (!reply.ok) {
        throw new Error('Request list unavailable');
      }
      const result = addonRequestsSchema.parse(await reply.json());
      if (this.request.signal.aborted) {
        return;
      }
      const rows: AddonRequestRow[] = [];
      for (const row of result.rows) {
        if (!this.admin() || row.decision === null) {
          rows.push(row);
        }
      }
      this.rowsValue.set(rows);
      this.toolsValue.set(result.tools);
    } catch (error) {
      const failure = error instanceof Error ? error : undefined;
      this.failed(failure, "We couldn't load add-on requests. Try Refresh requests.");
    }
  }

  /** Remove request details and stop outstanding reads when sign-in or permissions change. */
  private refused(reply: Response): boolean
  {
    if (reply.status !== 401 && reply.status !== 403) {
      return false;
    }
    this.accessLostValue.set(true);
    this.request.abort();
    this.rowsValue.set([]);
    this.toolsValue.set([]);
    this.closeForm();
    const message = this.admin() ? adminRefusal : memberRefusal;
    this.messageValue.set(message);
    return true;
  }

  /** Keep one change in flight and check its result before refreshing. */
  private async save(
    path: string,
    data: AddonRequestInput | AddonDecisionInput,
  ): Promise<boolean>
  {
    if (this.busy()) {
      return false;
    }
    this.busyValue.set(true);
    try {
      const options: RequestInit = { method: 'POST', signal: this.request.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) };
      const reply = await fetch(path, options);
      if (this.refused(reply)) {
        return false;
      }
      if (!reply.ok) {
        if (reply.status === 409) {
          this.messageValue.set('This request or tool changed. Refresh requests before deciding.');
          return false;
        }
        throw new Error('Request save unconfirmed');
      }
      if (this.request.signal.aborted) {
        return false;
      }
      this.messageValue.set('Saved. Refresh requests to see the latest outcome.');
      return true;
    } catch (error) {
      const failure = error instanceof Error ? error : undefined;
      this.failed(failure, 'Save unconfirmed. Refresh requests to check before sending again.');
      return false;
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Ignore cancellation and report the failure without exposing private details. */
  private failed(error: Error | undefined, message: string): void
  {
    if (this.request.signal.aborted) {
      return;
    }
    const cause = error ? error.name : missingCause;
    console.warn('Add-on request operation failed', { cause });
    this.messageValue.set(message);
  }
}
