/** @file Search for public tool addresses and cancel a lookup when its query changes. */
import { signal } from '@angular/core';
import { registrySearchReplySchema } from '@opencrane/protocol-tools-installation';
import type { RegistryEntry } from '@opencrane/protocol-tools-installation/types';
import { z } from 'zod';

/** Keep registry results with the search that produced them. */
export class RegistrySearchStore {
  private readonly accessLost: () => void;
  private pending?: AbortController;
  private readonly termValue = signal('');
  private readonly busyValue = signal(false);
  private readonly messageValue = signal('');
  private readonly rowsValue = signal<RegistryEntry[]>([]);

  /** Show the search text that the admin can still edit. */
  readonly term = this.termValue.asReadonly();
  /** Prevent a second lookup while the registry is answering. */
  readonly busy = this.busyValue.asReadonly();
  /** Explain how many results are available or why the search failed. */
  readonly message = this.messageValue.asReadonly();
  /** Offer checked addresses with exact name matches first. */
  readonly rows = this.rowsValue.asReadonly();

  /** Report a refusal to the installation form that owns this search. */
  constructor(accessLost: () => void) {
    this.accessLost = accessLost;
  }

  /** Cancel the registry lookup when its results no longer have a page to update. */
  close(): void {
    this.pending?.abort();
  }

  /** Discard outstanding results as soon as the search term changes. */
  edit(value: string): void {
    this.pending?.abort();
    this.termValue.set(value.trim());
    this.rowsValue.set([]);
    this.messageValue.set('');
    this.busyValue.set(false);
  }

  /** Ask the organisation server for matching addresses without registering any of them. */
  async search(): Promise<void> {
    const term = this.term();
    if (this.busy() || term.length < 2 || term.length > 80) return;

    const request = new AbortController();
    this.pending = request;
    this.busyValue.set(true);
    this.rowsValue.set([]);
    this.messageValue.set('Searching the MCP Registry…');
    try {
      const query = encodeURIComponent(term);
      const response = await fetch('/api/org/integrations/registry?search=' + query,
        { signal: request.signal, cache: 'no-store' });
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.accessLost();
        return;
      }
      if (response.status === 400) {
        this.messageValue.set('Check the app name and search again.');
        return;
      }
      if (!response.ok) throw new Error('Registry unavailable');
      const result = registrySearchReplySchema.parse(await response.json());
      if (request.signal.aborted) return;
      this.rowsValue.set(exactNamesFirst(result.rows, term));
      this.messageValue.set(searchSummary(result.rows.length));
    } catch (error) {
      if (request.signal.aborted) return;
      const category = error instanceof z.ZodError ? 'invalid_result' : 'unavailable';
      console.warn('MCP Registry search failed', { category });
      this.messageValue.set('We couldn’t reach the registry. Search again or enter the server URL.');
    } finally {
      if (!request.signal.aborted) this.busyValue.set(false);
    }
  }
}

/**
 * Put exact matches for the final name after the namespace first, preserving order within each
 * group.
 */
function exactNamesFirst(rows: RegistryEntry[], term: string) {
  const suffix = '/' + term.toLowerCase();
  const exact: RegistryEntry[] = [];
  const others: RegistryEntry[] = [];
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
