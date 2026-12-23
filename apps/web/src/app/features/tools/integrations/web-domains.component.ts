import { ChangeDetectionStrategy, Component, signal, type OnInit, type OnDestroy }
  from '@angular/core';
import { z } from 'zod';
import { egressDomainsSchema, egressDomainsStateSchema } from '@opencrane/protocol';

class WebSettingsFailure extends Error {
  readonly status: number;

  /** Preserve the HTTP status without keeping a private reply. */
  constructor(status: number) {
    super('Web access settings unavailable');
    this.status = status;
  }
}

/** Record only the operation and a safe cause or status. */
function reportFailure(error: unknown, operation: 'load' | 'save'): void {
  let cause: string | number = 'unexpected';
  if (error instanceof WebSettingsFailure) {
    cause = error.status;
  } else if (error instanceof TypeError) {
    cause = 'network';
  } else if (error instanceof SyntaxError) {
    cause = 'invalid_json';
  } else if (error instanceof z.ZodError) {
    cause = 'validation';
  }
  // Keep the cause without recording domain lists, reply bodies or exception messages.
  const diagnostic = { operation, cause };
  console.warn('Web access settings failed', diagnostic);
}

@Component({
  selector: 'oc-web-domains',
  templateUrl: './web-domains.component.html',
  styles: `:host { display: block; margin-block: 2rem; }
    section { border: 1px solid var(--line, #ddd); border-radius: .5rem; padding: 1.25rem; }
    form { display: grid; gap: .75rem; max-width: 40rem; }
    textarea { width: 100%; min-height: 6rem; box-sizing: border-box; padding: .75rem; }
    button { padding: .65rem 1rem; } .actions { display: flex; gap: .75rem; flex-wrap: wrap; }
    p { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WebDomains implements OnInit, OnDestroy {
  protected readonly text = signal('');
  protected readonly busy = signal(false);
  protected readonly loaded = signal(false);
  protected readonly message = signal('Loading web access settings…');
  private sequence = 0;
  private readonly request = new AbortController();

  /** Load the saved domain list before opening the editor. */
  ngOnInit(): void {
    void this.load();
  }
  /** Stop outstanding requests when the settings page closes. */
  ngOnDestroy(): void {
    this.request.abort();
  }

  /** Keep the draft in step with the domain text area. */
  protected edit(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) {
      this.text.set(event.target.value);
    }
  }

  /** Read current settings once and keep the revision needed to save them. */
  protected async load(): Promise<void> {
    if (this.busy() || this.request.signal.aborted) {
      return;
    }
    this.busy.set(true);
    try {
      const response = await fetch('/api/org/egress/domains',
        { signal: this.request.signal, cache: 'no-store' });
      this.requireSuccess(response);
      const value: unknown = await response.json();
      if (this.request.signal.aborted) {
        return;
      }
      this.showSaved(value);
    } catch (error) {
      if (!this.request.signal.aborted) {
        reportFailure(error, 'load');
        this.message.set('Could not load web access settings. Reload the saved list to try again.');
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Send the reviewed domain list against the revision that the administrator saw. */
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.loaded() || this.busy() || this.request.signal.aborted) {
      return;
    }
    const text = this.text();
    const entries = text.split(/\s+/u);
    /** Ignore blank lines in the domain list. */
    function notEmpty(value: string) {
      return value.length > 0;
    }
    const nonEmpty = entries.filter(notEmpty);
    const domains = egressDomainsSchema.safeParse(nonEmpty);
    if (!domains.success) {
      this.message.set('Enter up to 100 domain names, such as example.com, without URLs or wildcards.');
      return;
    }
    this.busy.set(true);
    const command = { commandId: crypto.randomUUID(), expectedSequence: this.sequence,
      domains: domains.data };
    const options = { method: 'POST', signal: this.request.signal,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(command) };
    try {
      const response = await fetch('/api/org/egress/domains', options);
      this.requireSuccess(response);
      const value: unknown = await response.json();
      if (this.request.signal.aborted) {
        return;
      }
      this.showSaved(value);
    } catch (error) {
      if (!this.request.signal.aborted) {
        reportFailure(error, 'save');
        this.loaded.set(false);
        this.message.set('Save outcome unknown. Reload the saved list before trying again.');
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Replace the draft and its revision with the confirmed domain settings. */
  private showSaved(value: unknown): void {
    const saved = egressDomainsStateSchema.parse(value);
    this.sequence = saved.sequence;
    this.text.set(saved.domains.join('\n'));
    this.loaded.set(true);
    if (saved.domains.length === 0) {
      this.message.set('Every domain is allowed.');
    } else {
      this.message.set('Saved. Only the listed domains are allowed.');
    }
  }

  /** Clear protected settings on a refusal before reporting a failed request. */
  private requireSuccess(response: Response): void {
    if (response.status === 401 || response.status === 403) {
      this.text.set('');
      this.loaded.set(false);
      this.message.set('Web access settings require an owner or admin.');
      this.request.abort();
    }
    if (!response.ok) {
      throw new WebSettingsFailure(response.status);
    }
  }
}
