/** @file Search for public tool addresses and cancel a lookup when its query changes. */
import { signal } from '@angular/core';
import { z } from 'zod';
import { registrySearchReplySchema } from '@opencrane/protocol-tools-installation';
import { RegistryNameLength } from '@opencrane/protocol-tools-installation/registry-query';
import type { RegistryEntry } from '@opencrane/protocol-tools-installation/types';

import { registrationsUrl } from './installation.types';

/** Classify a failed lookup without disclosing the name or the upstream response. */
const SearchFailure = {
  /** The registry page did not match the required fields. */
  Invalid: 'invalid_result',
  /** The registry page could not be read. */
  Unavailable: 'unavailable',
} as const;

/** Keep registry results with the search that produced them. */
export class RegistrySearchStore
{
  private readonly accessLost: () => void;
  private pending?: AbortController;
  private readonly termValue = signal('');
  private readonly busyValue = signal(false);
  private readonly messageValue = signal('');
  private readonly rowsValue = signal<RegistryEntry[]>([]);

  /** Use the same name limits in the input field and the submit check. */
  readonly nameLength = RegistryNameLength;
  /** Show the search text that the admin can still edit. */
  readonly term = this.termValue.asReadonly();
  /** Prevent a second lookup while the registry is answering. */
  readonly busy = this.busyValue.asReadonly();
  /** Explain how many results are available or why the search failed. */
  readonly message = this.messageValue.asReadonly();
  /** Offer checked addresses with exact name matches first. */
  readonly rows = this.rowsValue.asReadonly();

  /** Report a refusal to the installation form that owns this search. */
  constructor(accessLost: () => void)
  {
    this.accessLost = accessLost;
  }

  /** Cancel the registry lookup when its results no longer have a page to update. */
  close(): void
  {
    this.pending?.abort();
  }

  /** Discard outstanding results as soon as the search term changes. */
  edit(value: string): void
  {
    this.pending?.abort();
    this.termValue.set(value.trim());
    this.rowsValue.set([]);
    this.messageValue.set('');
    this.busyValue.set(false);
  }

  /** Ask the organisation server for matching addresses without registering any of them. */
  async search(): Promise<void>
  {
    const term = this.term();
    if (this.busy())
      return;
    if (term.length < this.nameLength.Minimum || term.length > this.nameLength.Maximum)
      return;

    const request = new AbortController();
    this.pending = request;
    this.busyValue.set(true);
    this.rowsValue.set([]);
    this.messageValue.set('Searching the MCP Registry…');
    try {
      const query = encodeURIComponent(term);
      const url = registrationsUrl + '/registry?search=' + query;
      const options: RequestInit = { signal: request.signal, cache: 'no-store' };
      const response = await fetch(url, options);
      if (request.signal.aborted)
        return;
      if (response.status === 401 || response.status === 403) {
        this.accessLost();
        return;
      }
      if (response.status === 400) {
        this.messageValue.set('Check the app name and search again.');
        return;
      }
      if (!response.ok)
        throw new Error('Registry unavailable');
      const result = registrySearchReplySchema.parse(await response.json());
      if (request.signal.aborted)
        return;
      this.rowsValue.set(exactNamesFirst(result.rows, term));
      this.messageValue.set(searchSummary(result.rows.length));
    } catch (error) {
      if (request.signal.aborted)
        return;
      const category = error instanceof z.ZodError
        ? SearchFailure.Invalid
        : SearchFailure.Unavailable;
      console.warn('MCP Registry search failed', { category });
      this.messageValue.set('We couldn’t reach the registry. Search again or enter the server URL.');
    } finally {
      if (!request.signal.aborted)
        this.busyValue.set(false);
    }
  }
}

/**
 * Put exact matches for the final name after the namespace first, preserving order within each
 * group.
 */
function exactNamesFirst(rows: RegistryEntry[], term: string)
{
  const suffix = '/' + term.toLowerCase();
  const exact: RegistryEntry[] = [];
  const others: RegistryEntry[] = [];
  for (const row of rows) {
    const name = row.name.toLowerCase();
    if (name.endsWith(suffix))
      exact.push(row);
    else
      others.push(row);
  }
  return [...exact, ...others];
}

/** Tell the admin how many remote addresses need review or suggest a different search. */
function searchSummary(count: number): string
{
  if (!count)
    return 'No remote apps found. Try a shorter name or enter the server URL.';
  if (count === 1)
    return '1 remote address found. Check the address before using it.';
  return count + ' remote addresses found. Check which one you need.';
}
