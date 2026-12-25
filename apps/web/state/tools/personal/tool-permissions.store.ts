/** @file Keep personal tool choices with the server the member is reviewing. */

import { signal, type Signal } from '@angular/core';
import { personalToolPermissionsSchema } from '@opencrane/protocol-tools-permissions';
import type { PersonalToolPermission } from '@opencrane/protocol-tools-permissions/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

import { ToolMode, modeWords } from '../policy/tool-policy-choices';

const missingCause = 'Unknown';

/** Read and save the current member’s permissions for one tool server. */
export class ToolPermissionsStore
{
  private readonly serverId: Signal<string>;
  private readonly rowsValue = signal<PersonalToolPermission[]>([]);
  private readonly messageValue = signal('Loading your tool choices…');
  private readonly savingValue = signal(false);

  /** Show the saved permission mode for each available tool. */
  readonly rows = this.rowsValue.asReadonly();
  /** Explain whether a personal choice was saved or needs another check. */
  readonly message = this.messageValue.asReadonly();
  /** Block overlapping changes to the member’s tool choices. */
  readonly saving = this.savingValue.asReadonly();

  /** Save each choice for the server whose tools the member is viewing. */
  constructor(serverId: Signal<string>)
  {
    this.serverId = serverId;
  }

  /** Read the saved modes when the member opens a tool’s permissions. */
  start(): void
  {
    void this.load();
  }

  /** Request only the current member’s choices for the selected server. */
  private url(): string
  {
    return `/api/my/tools/${encodeURIComponent(this.serverId())}/permissions`;
  }

  /** Read fresh choices before offering another edit. */
  private async load(): Promise<void>
  {
    try {
      const options = { cache: 'no-store' } as const;
      const reply = await fetch(this.url(), options);
      if (!reply.ok) {
        throw new Error('Tool choices unavailable');
      }
      const permissions = personalToolPermissionsSchema.parse(await reply.json());
      this.rowsValue.set(permissions.rows);
      this.messageValue.set('');
    } catch (error) {
      const failure = error instanceof Error ? error : undefined;
      this.failed(failure, "We couldn't load your tool choices. Reload to try again.");
    }
  }

  /** Submit one choice against the revision the member reviewed. */
  async save(
    row: PersonalToolPermission,
    mode: typeof ToolMode.ask | typeof ToolMode.block,
  ): Promise<void>
  {
    if (this.saving()) {
      return;
    }
    this.savingValue.set(true);
    this.messageValue.set('Saving…');
    const command = { toolName: row.toolName, mode, expectedSequence: row.sequence,
      commandId: crypto.randomUUID() };
    try {
      const options = { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command) };
      const reply = await fetch(this.url(), options);
      if (!reply.ok) {
        throw new Error('Tool choice not confirmed');
      }
      const receipt = appendReceiptSchema.parse(await reply.json());
      /** Keep every other tool at its saved mode and revision. */
      function updateChoice(choice: PersonalToolPermission)
      {
        if (choice.toolName !== row.toolName) {
          return choice;
        }
        return { ...choice, mode, sequence: receipt.sequence };
      }
      const currentRows = this.rows();
      const updatedRows = currentRows.map(updateChoice);
      this.rowsValue.set(updatedRows);
      this.messageValue.set(`${row.toolName}: ${modeWords(mode)} saved.`);
    } catch (error) {
      const failure = error instanceof Error ? error : undefined;
      this.failed(failure, "We couldn't confirm the change. Reload to check your saved choice.");
    } finally {
      this.savingValue.set(false);
    }
  }

  /** Hide the choices until a reload confirms what was saved. */
  private failed(error: Error | undefined, message: string): void
  {
    const cause = error ? error.name : missingCause;
    console.warn('Tool choices unavailable', { cause });
    // Prevent another edit until a reload confirms whether the save succeeded.
    this.rowsValue.set([]);
    this.messageValue.set(message);
  }
}
