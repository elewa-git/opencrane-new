import { z } from 'zod';
import { ChangeDetectionStrategy, Component, input, signal, type OnInit } from '@angular/core';
import { personalToolPermissionsSchema, type PersonalToolPermission } from '@opencrane/protocol';

@Component({
  selector: 'oc-tool-permissions',
  templateUrl: './tool-permissions.html',
  styleUrl: './tool-permissions.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolPermissions implements OnInit {
  readonly serverId = input.required<string>();
  protected readonly rows = signal<PersonalToolPermission[]>([]);
  protected readonly message = signal('Loading your tool choices…');
  protected readonly saving = signal(false);

  ngOnInit(): void {
    void this.load();
  }

  private url(): string {
    return `/api/my/tools/${encodeURIComponent(this.serverId())}/permissions`;
  }

  private async load(): Promise<void> {
    try {
      const options = { cache: 'no-store' } as const;
      const reply = await fetch(this.url(), options);
      if (!reply.ok) {
        throw new Error('Tool choices unavailable');
      }
      const body: unknown = await reply.json();
      this.rows.set(personalToolPermissionsSchema.parse(body).rows);
      this.message.set('');
    } catch (error) {
      this.failed(error, "We couldn't load your tool choices. Reload to try again.");
    }
  }

  protected async save(row: PersonalToolPermission, mode: 'ask' | 'block'): Promise<void> {
    if (this.saving()) {
      return;
    }
    this.saving.set(true);
    this.message.set('Saving…');
    const command = { toolName: row.toolName, mode, expectedSequence: row.sequence,
      commandId: crypto.randomUUID() };
    try {
      const options = { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command) };
      const reply = await fetch(this.url(), options);
      if (!reply.ok) {
        throw new Error('Tool choice not confirmed');
      }
      const body: unknown = await reply.json();
      const receipt = savedChoiceSchema.parse(body);
      function updateChoice(choice: PersonalToolPermission) {
        if (choice.toolName !== row.toolName) {
          return choice;
        }
        return { ...choice, mode, sequence: receipt.sequence };
      }
      const currentRows = this.rows();
      const updatedRows = currentRows.map(updateChoice);
      this.rows.set(updatedRows);
      this.message.set(`${row.toolName}: ${mode === 'block' ? 'Block' : 'Ask'} saved.`);
    } catch (error) {
      this.failed(error, "We couldn't confirm the change. Reload to check your saved choice.");
    } finally {
      this.saving.set(false);
    }
  }

  private failed(error: unknown, message: string): void {
    const cause = error instanceof Error ? error.name : 'Unknown';
    console.warn('Tool choices unavailable', { cause });
    // Prevent another edit until a reload confirms whether the save succeeded.
    this.rows.set([]);
    this.message.set(message);
  }
}

const savedChoiceSchema = z.object({ status: z.literal('appended'), sequence: z.int().positive() });
