/** @file Keep the saved web access settings separate from edits awaiting confirmation. */

import { signal } from '@angular/core';
import { z } from 'zod';
import { egressDomainsStateSchema } from '@opencrane/protocol-computers-destinations';

import { RequestProblem } from '../../../connection/reads/request-problem.types';
import { ToolRequest } from '../../tool-request.types';

class WebSettingsFailure extends Error
{
  readonly status: number;

  /** Preserve the HTTP status without keeping a private reply. */
  constructor(status: number)
  {
    super('Web access settings unavailable');
    this.status = status;
  }
}

/** Record only the operation and a safe cause or status. */
function reportFailure(
  error: Error | undefined,
  operation: typeof ToolRequest.Load | typeof ToolRequest.Save,
): void
{
  let cause: string | number = RequestProblem.Unexpected;
  if (error instanceof WebSettingsFailure) {
    cause = error.status;
  } else if (error instanceof TypeError) {
    cause = RequestProblem.Network;
  } else if (error instanceof SyntaxError) {
    cause = RequestProblem.InvalidJson;
  } else if (error instanceof z.ZodError) {
    cause = RequestProblem.Validation;
  }
  // Keep the cause without recording domain lists, reply bodies or exception messages.
  const diagnostic = { operation, cause };
  console.warn('Web access settings failed', diagnostic);
}

/** Keep the editable domain list and the revision needed to save it together. */
export class WebDomainsStore
{
  private readonly textValue = signal('');
  private readonly busyValue = signal(false);
  private readonly loadedValue = signal(false);
  private readonly messageValue = signal('Loading web access settings…');

  /** Keep the administrator’s edited list until a reload or successful save. */
  readonly text = this.textValue.asReadonly();
  /** Disable additional requests while reading or saving the list. */
  readonly busy = this.busyValue.asReadonly();
  /** Permit a save only after reading the current settings. */
  readonly loaded = this.loadedValue.asReadonly();
  /** Explain whether the settings were loaded or require further action. */
  readonly message = this.messageValue.asReadonly();
  private sequence = 0;
  private readonly request = new AbortController();

  /** Stop outstanding requests when the settings page closes. */
  close(): void
  {
    this.request.abort();
  }

  /** Keep the exact text until the administrator submits or reloads. */
  edit(value: string): void
  {
    this.textValue.set(value);
  }

  /** Read current settings once and keep the revision needed to save them. */
  async load(): Promise<void>
  {
    if (this.busy() || this.request.signal.aborted) {
      return;
    }
    this.busyValue.set(true);
    try {
      const response = await fetch('/api/org/egress/domains',
        { signal: this.request.signal, cache: 'no-store' });
      this.requireSuccess(response);
      const saved = egressDomainsStateSchema.parse(await response.json());
      if (this.request.signal.aborted) {
        return;
      }
      this.showSaved(saved);
    } catch (error) {
      if (!this.request.signal.aborted) {
        reportFailure(error instanceof Error ? error : undefined, ToolRequest.Load);
        this.messageValue.set('Could not load web access settings. Reload the saved list to try again.');
      }
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Send the reviewed domain list against the revision that the administrator saw. */
  async save(): Promise<void>
  {
    if (!this.loaded() || this.busy() || this.request.signal.aborted) {
      return;
    }
    const text = this.text();
    const entries = text.split(/\s+/u);
    /** Ignore blank lines in the domain list. */
    function notEmpty(value: string)
    {
      return value.length > 0;
    }
    const nonEmpty = entries.filter(notEmpty);
    const domains = egressDomainsStateSchema.shape.domains.safeParse(nonEmpty);
    if (!domains.success) {
      this.messageValue.set('Enter up to 100 domain names, such as example.com, without URLs or wildcards.');
      return;
    }
    this.busyValue.set(true);
    const command = { commandId: crypto.randomUUID(), expectedSequence: this.sequence,
      domains: domains.data };
    const options = { method: 'POST', signal: this.request.signal,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(command) };
    try {
      const response = await fetch('/api/org/egress/domains', options);
      this.requireSuccess(response);
      const saved = egressDomainsStateSchema.parse(await response.json());
      if (this.request.signal.aborted) {
        return;
      }
      this.showSaved(saved);
    } catch (error) {
      if (!this.request.signal.aborted) {
        reportFailure(error instanceof Error ? error : undefined, ToolRequest.Save);
        this.loadedValue.set(false);
        this.messageValue.set('Save outcome unknown. Reload the saved list before trying again.');
      }
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Replace the draft and its revision with the confirmed domain settings. */
  private showSaved(saved: z.infer<typeof egressDomainsStateSchema>): void
  {
    this.sequence = saved.sequence;
    this.textValue.set(saved.domains.join('\n'));
    this.loadedValue.set(true);
    if (saved.domains.length === 0) {
      this.messageValue.set('Every domain is allowed.');
    } else {
      this.messageValue.set('Saved. Only the listed domains are allowed.');
    }
  }

  /** Clear protected settings on a refusal before reporting a failed request. */
  private requireSuccess(response: Response): void
  {
    if (response.status === 401 || response.status === 403) {
      this.textValue.set('');
      this.loadedValue.set(false);
      this.messageValue.set('Web access settings require an owner or admin.');
      this.request.abort();
    }
    if (!response.ok) {
      throw new WebSettingsFailure(response.status);
    }
  }
}
