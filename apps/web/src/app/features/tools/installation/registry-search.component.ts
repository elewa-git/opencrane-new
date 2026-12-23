import { ChangeDetectionStrategy, Component, output, signal, type OnDestroy } from '@angular/core';
import { z } from 'zod';

const entry = z.object({
  name: z.string().min(1).max(200),
  version: z.string().min(1).max(200),
  description: z.string().max(500),
  locator: z.url().max(2048).startsWith('https://'),
});
const responseSchema = z.object({ rows: z.array(entry).max(20) });

@Component({
  selector: 'oc-registry-search',
  templateUrl: './registry-search.component.html',
  styleUrl: './registry-search.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegistrySearch implements OnDestroy {
  readonly chosen = output<string>();
  readonly accessLost = output<void>();
  protected readonly term = signal('');
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly rows = signal<z.infer<typeof entry>[]>([]);
  private pending?: AbortController;

  /** Cancel the registry lookup when its results no longer have a page to update. */
  ngOnDestroy(): void {
    this.pending?.abort();
  }

  /** Discard outstanding results as soon as the search term changes. */
  protected edit(value: string): void {
    this.pending?.abort();
    this.term.set(value.trim());
    this.rows.set([]);
    this.message.set('');
    this.busy.set(false);
  }

  /** Ask the organisation server for matching addresses without registering any of them. */
  protected async search(event: Event): Promise<void> {
    event.preventDefault();
    const term = this.term();
    if (this.busy() || term.length < 2 || term.length > 80) return;

    const request = new AbortController();
    this.pending = request;
    this.busy.set(true);
    this.rows.set([]);
    this.message.set('Searching the MCP Registry…');
    try {
      const query = encodeURIComponent(term);
      const response = await fetch('/api/org/integrations/registry?search=' + query,
        { signal: request.signal, cache: 'no-store' });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.accessLost.emit();
        return;
      }
      if (response.status === 400) {
        this.message.set('Check the app name and search again.');
        return;
      }
      if (!response.ok) throw new Error('Registry unavailable');
      const raw: unknown = await response.json();
      if (request.signal.aborted) return;
      const result = responseSchema.parse(raw);
      this.rows.set(exactNamesFirst(result.rows, term));
      this.message.set(searchSummary(result.rows.length));
    } catch (error) {
      if (request.signal.aborted) return;
      const category = error instanceof z.ZodError ? 'invalid_result' : 'unavailable';
      console.warn('MCP Registry search failed', { category });
      this.message.set('We couldn’t reach the registry. Search again or enter the server URL.');
    } finally {
      if (!request.signal.aborted) this.busy.set(false);
    }
  }
}

/**
 * Put exact matches for the final name after the namespace first, preserving order within each
 * group.
 */
function exactNamesFirst(rows: z.infer<typeof entry>[], term: string) {
  const suffix = '/' + term.toLowerCase();
  const exact = [];
  const others = [];
  for (const row of rows) {
    if (row.name.toLowerCase().endsWith(suffix)) exact.push(row);
    else others.push(row);
  }
  return [...exact, ...others];
}

/** Tell the admin how many remote addresses need review or suggest a different search. */
function searchSummary(count: number): string {
  if (!count) return 'No remote apps found. Try a shorter name or enter the server URL.';
  if (count === 1) return '1 remote address found. Check the address before using it.';
  return count + ' remote addresses found. Check which one you need.';
}
