import { ChangeDetectionStrategy, Component, signal, type OnInit, type OnDestroy }
  from '@angular/core';
import { egressDomainsSchema, egressDomainsStateSchema } from '@opencrane/protocol';

@Component({
  selector: 'oc-web-domains',
  templateUrl: './web-domains.html',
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

  ngOnInit(): void {
    void this.load();
  }
  ngOnDestroy(): void {
    this.request.abort();
  }

  protected edit(event: Event): void {
    if (event.target instanceof HTMLTextAreaElement) this.text.set(event.target.value);
  }

  protected async load(): Promise<void> {
    if (this.busy() || this.request.signal.aborted) return;
    this.busy.set(true);
    try {
      const response = await fetch('/api/org/egress/domains',
        { signal: this.request.signal, cache: 'no-store' });
      this.requireSuccess(response);
      const value: unknown = await response.json();
      if (this.request.signal.aborted) return;
      this.showSaved(value);
    } catch {
      if (!this.request.signal.aborted) {
        this.message.set('Could not load web access settings. Reload the saved list to try again.');
      }
    } finally { this.busy.set(false); }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.loaded() || this.busy() || this.request.signal.aborted) return;
    const entries = this.text().split(/\s+/u);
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
      if (this.request.signal.aborted) return;
      this.showSaved(value);
    } catch {
      if (!this.request.signal.aborted) {
        this.loaded.set(false);
        this.message.set('Save outcome unknown. Reload the saved list before trying again.');
      }
    } finally { this.busy.set(false); }
  }

  private showSaved(value: unknown): void {
    const saved = egressDomainsStateSchema.parse(value);
    this.sequence = saved.sequence;
    this.text.set(saved.domains.join('\n'));
    this.loaded.set(true);
    if (saved.domains.length === 0) this.message.set('Every domain is allowed.');
    else this.message.set('Saved. Only the listed domains are allowed.');
  }

  private requireSuccess(response: Response): void {
    if (response.status === 401 || response.status === 403) {
      this.text.set('');
      this.loaded.set(false);
      this.message.set('Web access settings require an owner or admin.');
      this.request.abort();
    }
    if (!response.ok) throw new Error('Web access settings unavailable');
  }
}
