import { ChangeDetectionStrategy, Component, input, output, signal,
  type OnChanges, type OnDestroy, type OnInit, type SimpleChanges } from '@angular/core';
import { chatContextSchema, personalConnectionSettingsSchema } from '@opencrane/protocol';
import { z } from 'zod';

const identifier = personalConnectionSettingsSchema.shape.serverId;
const assistantNameSchema = z.string();
const nullableAssistantNameSchema = assistantNameSchema.nullable();
const assistantSchema = z.object({
  assistantId: identifier,
  name: nullableAssistantNameSchema.optional(),
  canStartSession: z.boolean(),
});
const assistantListSchema = z.object({ rows: z.array(assistantSchema) });
const integerSchema = z.int();
const receiptSchema = z.object({ changeRef: identifier, sequence: integerSchema.positive() });
const pendingSchema = z.object({ changeRef: identifier });
type FailureCategory = 'http' | 'receipt_identity';

class AssistantChoicesFailure extends Error {
  readonly category: FailureCategory;

  /** Keep the kind of failure without including private connection details. */
  constructor(category: FailureCategory) {
    super('Assistant choices unavailable');
    this.category = category;
  }
}

/** Report the operation and a safe cause without including personal details. */
function reportFailure(error: unknown, operation: 'load' | 'save' | 'status'): void {
  let category = 'unexpected';
  if (error instanceof AssistantChoicesFailure) {
    category = error.category;
  } else if (error instanceof z.ZodError) {
    category = 'validation';
  } else if (error instanceof SyntaxError) {
    category = 'invalid_json';
  } else if (error instanceof TypeError) {
    category = 'network';
  }
  // Log only fixed categories: exception messages and validation inputs can contain private data.
  const diagnostic = { component: 'key-assistants', operation, category };
  console.warn('Personal key assistant choices failed', diagnostic);
}

type Settings = z.infer<typeof personalConnectionSettingsSchema>;

@Component({
  selector: 'oc-key-assistants',
  template: `<fieldset [disabled]="busy() || !currentKey() || pending() || !settings()">
    <legend>Assistants that may use this connection</legend>
    @for (assistant of assistants(); track assistant.assistantId) {
      <label><input type="checkbox" [checked]="allowed().includes(assistant.assistantId)"
        (change)="toggle(assistant.assistantId, $event)" /> {{ assistant.name }}</label>
    }
  </fieldset>
  @if (!currentKey()) { <p>You can change assistant access for the selected account.</p> }
  @if (message()) { <p role="status">{{ message() }}</p> }
  @if (pending()) {
    <button type="button" (click)="checkStatus()" [disabled]="busy()">Check change status</button>
  }`,
  styles: `:host { display: block; margin-block: 1rem; }
    fieldset { min-width: 0; border: 1px solid var(--border, #ddd); border-radius: .5rem; }
    label { display: flex; align-items: center; gap: .5rem; padding: .65rem; }
    input { width: 1.1rem; height: 1.1rem; flex: 0 0 auto; }
    p, legend { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KeyAssistants implements OnInit, OnDestroy, OnChanges {
  readonly serverId = input.required<string>();
  readonly profileId = input.required<string>();
  readonly profileRevision = input.required<number>();
  readonly selected = input.required<boolean>();
  readonly refreshVersion = input(0);
  readonly changed = output();
  protected readonly assistants = signal<{ assistantId: string; name: string }[]>([]);
  protected readonly allowed = signal<string[]>([]);
  protected readonly settings = signal<Settings | null>(null);
  protected readonly busy = signal(false);
  protected readonly pending = signal<string | null>(null);
  protected readonly message = signal('Loading assistant choices…');
  private readonly request = new AbortController();

  /** Recover an earlier command before deciding whether another change is possible. */
  ngOnInit(): void {
    const stored = sessionStorage.getItem(this.storageKey());
    if (stored) {
      const raw: unknown = JSON.parse(stored);
      const parsed = pendingSchema.safeParse(raw);
      if (parsed.success) {
        this.pending.set(parsed.data.changeRef);
      }
    }
    void this.load();
  }

  /** Refresh consent with the profile list after the page asks for new results. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['refreshVersion']?.firstChange === false) {
      void this.load();
    }
  }

  /** Require the displayed key and the saved selection to name the same profile. */
  protected currentKey(): boolean {
    return this.selected() && this.settings()?.selectedProfileId === this.profileId();
  }

  /** Cancel pending requests when this assistant panel closes. */
  ngOnDestroy(): void {
    this.request.abort();
  }

  /** Keep the server ID in a single escaped part of the request path. */
  private baseUrl(): string {
    return `/api/my/tools/${encodeURIComponent(this.serverId())}`;
  }

  /** Keep the original permission reference with the correct server. */
  private storageKey(): string {
    return `key-assistants:${this.serverId()}`;
  }

  /** Read the current settings or command result without a cached reply. */
  private async get(url: string): Promise<unknown> {
    const options = { cache: 'no-store' as const, signal: this.request.signal };
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new AssistantChoicesFailure('http');
    }
    return response.json();
  }

  /** Offer the personal assistant and only shared assistants the person can start. */
  private async load(): Promise<void> {
    try {
      const reads = [
        this.get(`${this.baseUrl()}/connection`),
        this.get('/api/chat'),
        this.get('/api/assistants'),
      ];
      const [rawSettings, rawContext, rawAssistants] = await Promise.all(reads);
      if (this.request.signal.aborted) {
        return;
      }
      const settings = personalConnectionSettingsSchema.parse(rawSettings);
      const context = chatContextSchema.parse(rawContext);
      const shared = assistantListSchema.parse(rawAssistants);
      const assistants = [];
      if (context.assistantId) {
        const own = { assistantId: context.assistantId, name: 'Your personal assistant' };
        assistants.push(own);
      }
      for (const assistant of shared.rows) {
        if (!assistant.canStartSession) {
          continue;
        }
        const sharedAssistant = {
          assistantId: assistant.assistantId,
          name: assistant.name ?? 'Shared assistant',
        };
        assistants.push(sharedAssistant);
      }
      this.assistants.set(assistants);
      const defaultAssistants = context.assistantId ? [context.assistantId] : [];
      const allowedAssistants = settings.allowedAssistantIds ?? defaultAssistants;
      this.allowed.set(allowedAssistants);
      this.settings.set(settings);
      this.message.set(this.pending() ? 'Outcome unknown. Check the original change.' : '');
    } catch (error) {
      reportFailure(error, 'load');
      this.settings.set(null);
      this.assistants.set([]);
      this.allowed.set([]);
      this.message.set('Assistant choices could not be loaded. Refresh My tools to try again.');
    }
  }

  /** Show the saved choice until the server confirms this selection change. */
  protected async toggle(assistantId: string, event: Event): Promise<void> {
    const settings = this.settings();
    const target = event.target;
    if (!settings || !this.currentKey() || !(target instanceof HTMLInputElement) ||
        this.pending() || this.busy()) {
      return;
    }
    const allowed = new Set(this.allowed());
    if (target.checked) {
      allowed.add(assistantId);
    } else {
      allowed.delete(assistantId);
    }
    const allowedAssistantIds = [...allowed];
    // Keep the saved choice visible until the server confirms this change.
    target.checked = this.allowed().includes(assistantId);
    const changeRef = crypto.randomUUID();
    this.pending.set(changeRef);
    const pending = { changeRef };
    const stored = JSON.stringify(pending);
    sessionStorage.setItem(this.storageKey(), stored);
    this.busy.set(true);
    try {
      const command = {
        action: 'select',
        connectionId: settings.connectionId,
        changeRef,
        expectedSequence: settings.selectionRevision,
        profileId: this.profileId(),
        profileRevision: this.profileRevision(),
        allowedAssistantIds,
      };
      const options = {
        method: 'POST',
        cache: 'no-store' as const,
        signal: this.request.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
      };
      const response = await fetch(`${this.baseUrl()}/selection`, options);
      if (await this.handleRefusal(response)) {
        return;
      }
      if (!response.ok) {
        throw new AssistantChoicesFailure('http');
      }
      const raw: unknown = await response.json();
      const receipt = receiptSchema.parse(raw);
      if (receipt.changeRef !== changeRef) {
        throw new AssistantChoicesFailure('receipt_identity');
      }
      const updatedSettings = { ...settings, selectionRevision: receipt.sequence };
      this.settings.set(updatedSettings);
      this.allowed.set(allowedAssistantIds);
      this.clearPending();
      this.message.set('Assistant choices saved. New calls use this list.');
    } catch (error) {
      reportFailure(error, 'save');
      this.message.set('Outcome unknown. Check the original change before changing this list again.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Remove private choices on refusal and reload the saved selection on conflict. */
  private async handleRefusal(response: Response): Promise<boolean> {
    if (response.status === 401 || response.status === 403) {
      this.clearPending();
      this.settings.set(null);
      this.assistants.set([]);
      this.allowed.set([]);
      this.message.set('Access changed. Refresh My tools after signing in again.');
      return true;
    }
    if (response.status === 409) {
      this.clearPending();
      await this.load();
      this.changed.emit();
      this.message.set('Your choice changed elsewhere. Review the current list before changing it.');
      return true;
    }
    if (response.status === 400 || response.status === 413) {
      this.clearPending();
      await this.load();
      this.message.set('This change was refused. Review your choices before trying again.');
      return true;
    }
    return false;
  }

  /** Check the original reference before reloading the confirmed choices. */
  protected async checkStatus(): Promise<void> {
    const changeRef = this.pending();
    if (!changeRef || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const raw = await this.get(`${this.baseUrl()}/selection/changes/${changeRef}`);
      const receipt = receiptSchema.parse(raw);
      if (receipt.changeRef !== changeRef) {
        throw new AssistantChoicesFailure('receipt_identity');
      }
      this.clearPending();
      await this.load();
    } catch (error) {
      reportFailure(error, 'status');
      this.message.set('Still unknown. Check the original change again later.');
    } finally {
      this.busy.set(false);
    }
  }

  /** Release the saved reference when the outcome permits another choice. */
  private clearPending(): void {
    this.pending.set(null);
    sessionStorage.removeItem(this.storageKey());
  }
}
