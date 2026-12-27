/** @file Save which assistants can use a personal key and check the receipt before showing it. */

import { signal, type Signal } from '@angular/core';
import { z } from 'zod';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import {
  personalConnectionSettingsSchema,
  keyAssistantListSchema,
  keyAssistantReceiptSchema,
  pendingKeyAssistantSchema,
  connectionSelectionBodySchema,
} from '@opencrane/protocol-tools-personal';
import type { PersonalConnectionSettings } from '@opencrane/protocol-tools-personal/types';

import { RequestProblem } from '../../../connection/reads/request-problem.types';
import { ToolRequest } from '../../tool-request.types';
import { ChoiceFailure, type Assistant } from './key-assistants.types';

const unnamedAssistant = 'Shared assistant';
const pendingMessage = 'Outcome unknown. Check the original change.';
const [personalSelection] = connectionSelectionBodySchema.options;

class AssistantChoicesFailure extends Error
{
  readonly category: ChoiceFailure;

  /** Keep the kind of failure without including private connection details. */
  constructor(category: ChoiceFailure)
  {
    super('Assistant choices unavailable');
    this.category = category;
  }
}

/** Report the operation and a safe cause without including personal details. */
function reportFailure(error: Error | undefined, operation: ToolRequest): void
{
  let category: string = RequestProblem.Unexpected;
  if (error instanceof AssistantChoicesFailure) {
    category = error.category;
  } else if (error instanceof z.ZodError) {
    category = RequestProblem.Validation;
  } else if (error instanceof SyntaxError) {
    category = RequestProblem.InvalidJson;
  } else if (error instanceof TypeError) {
    category = RequestProblem.Network;
  }
  // Log only fixed categories: exception messages and validation inputs can contain private data.
  const diagnostic = { component: 'key-assistants', operation, category };
  console.warn('Personal key assistant choices failed', diagnostic);
}

/** Report a validation failure only when the caller is ready to use this reply. */
function _checkedReply<Reply>(result: z.ZodSafeParseResult<Reply>): Reply
{
  if (!result.success)
  {
    throw result.error;
  }
  return result.data;
}

/** Apply assistant choices only to the selected personal key and profile revision. */
export class KeyAssistantsStore
{
  private readonly serverId: Signal<string>;
  private readonly profileId: Signal<string>;
  private readonly profileRevision: Signal<number>;
  private readonly selected: Signal<boolean>;
  private readonly changed: () => void;
  private readonly request = new AbortController();
  private readonly assistantsValue = signal<Assistant[]>([]);
  private readonly allowedValue = signal<string[]>([]);
  private readonly settingsValue = signal<PersonalConnectionSettings | null>(null);
  private readonly busyValue = signal(false);
  private readonly pendingValue = signal<string | null>(null);
  private readonly messageValue = signal('Loading assistant choices…');

  /** Show the assistants the member may choose for this connection. */
  readonly assistants = this.assistantsValue.asReadonly();
  /** Keep the selected assistant ids together while the member edits them. */
  readonly allowed = this.allowedValue.asReadonly();
  /** Check the selected profile against the latest personal connection settings. */
  readonly settings = this.settingsValue.asReadonly();
  /** Prevent a second save while a request is in progress. */
  readonly busy = this.busyValue.asReadonly();
  /** Retain the reference needed to check an unconfirmed change. */
  readonly pending = this.pendingValue.asReadonly();
  /** Explain whether the choice is saved or still needs a check. */
  readonly message = this.messageValue.asReadonly();

  /** Use the profile and revision currently shown beside the assistant choices. */
  constructor(
    serverId: Signal<string>,
    profileId: Signal<string>,
    profileRevision: Signal<number>,
    selected: Signal<boolean>,
    changed: () => void,
  )
  {
    this.serverId = serverId;
    this.profileId = profileId;
    this.profileRevision = profileRevision;
    this.selected = selected;
    this.changed = changed;
  }

  /** Recover an earlier command before deciding whether another change is possible. */
  start(): void
  {
    const stored = sessionStorage.getItem(this.storageKey());
    if (stored) {
      const parsed = pendingKeyAssistantSchema.safeParse(JSON.parse(stored));
      if (parsed.success) {
        this.pendingValue.set(parsed.data.changeRef);
      }
    }
    void this.load();
  }

  /** Require the displayed key and the saved selection to name the same profile. */
  currentKey(): boolean
  {
    return this.selected() && this.settings()?.selectedProfileId === this.profileId();
  }

  /** Cancel pending requests when this assistant panel closes. */
  close(): void
  {
    this.request.abort();
  }

  /** Keep the server ID in a single escaped part of the request path. */
  private baseUrl(): string
  {
    return `/api/my/tools/${encodeURIComponent(this.serverId())}`;
  }

  /** Keep the original permission reference with the correct server. */
  private storageKey(): string
  {
    return `key-assistants:${this.serverId()}`;
  }

  /** Check each reply on arrival but let the panel discard a cancelled group of reads. */
  private async get<Reply, Input>(
    url: string,
    schema: z.ZodType<Reply, Input>,
  ): Promise<z.ZodSafeParseResult<Reply>>
  {
    const options = { cache: 'no-store' as const, signal: this.request.signal };
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new AssistantChoicesFailure(ChoiceFailure.Http);
    }
    return schema.safeParse(await response.json());
  }

  /** Offer the personal assistant and only shared assistants the person can start. */
  async load(): Promise<void>
  {
    try {
      const reads = [
        this.get(`${this.baseUrl()}/connection`, personalConnectionSettingsSchema),
        this.get('/api/chat', chatContextSchema),
        this.get('/api/assistants', keyAssistantListSchema),
      ] as const;
      const [connection, chat, list] = await Promise.all(reads);
      if (this.request.signal.aborted) {
        return;
      }
      const settings = _checkedReply(connection);
      const context = _checkedReply(chat);
      const shared = _checkedReply(list);
      const assistants: Assistant[] = [];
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
          name: assistant.name ?? unnamedAssistant,
        };
        assistants.push(sharedAssistant);
      }
      this.assistantsValue.set(assistants);
      const defaultAssistants = context.assistantId ? [context.assistantId] : [];
      const allowedAssistants = settings.allowedAssistantIds ?? defaultAssistants;
      this.allowedValue.set(allowedAssistants);
      this.settingsValue.set(settings);
      let message = '';
      if (this.pending())
        message = pendingMessage;
      this.messageValue.set(message);
    } catch (error) {
      reportFailure(error instanceof Error ? error : undefined, ToolRequest.Load);
      this.settingsValue.set(null);
      this.assistantsValue.set([]);
      this.allowedValue.set([]);
      this.messageValue.set('Assistant choices could not be loaded. Refresh My tools to try again.');
    }
  }

  /** Show the saved choice until the server confirms this selection change. */
  async toggle(
    assistantId: string,
    checked: boolean,
    restore: (saved: boolean) => void,
  ): Promise<void>
  {
    const settings = this.settings();
    if (!settings || !this.currentKey() || this.pending() || this.busy())
    {
      return;
    }
    const allowed = new Set(this.allowed());
    if (checked) {
      allowed.add(assistantId);
    } else {
      allowed.delete(assistantId);
    }
    const allowedAssistantIds = [...allowed];
    // Keep the saved choice visible until the server confirms this change.
    const savedChoices = this.allowed();
    restore(savedChoices.includes(assistantId));
    const changeRef = crypto.randomUUID();
    this.pendingValue.set(changeRef);
    const pending = { changeRef };
    const stored = JSON.stringify(pending);
    sessionStorage.setItem(this.storageKey(), stored);
    this.busyValue.set(true);
    try {
      const command: z.input<typeof connectionSelectionBodySchema> = {
        action: personalSelection.shape.action.value,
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
        throw new AssistantChoicesFailure(ChoiceFailure.Http);
      }
      const receipt = keyAssistantReceiptSchema.parse(await response.json());
      if (receipt.changeRef !== changeRef) {
        throw new AssistantChoicesFailure(ChoiceFailure.Receipt);
      }
      const updatedSettings = { ...settings, selectionRevision: receipt.sequence };
      this.settingsValue.set(updatedSettings);
      this.allowedValue.set(allowedAssistantIds);
      this.clearPending();
      this.messageValue.set('Assistant choices saved. New calls use this list.');
    } catch (error) {
      reportFailure(error instanceof Error ? error : undefined, ToolRequest.Save);
      this.messageValue.set('Outcome unknown. Check the original change before changing this list again.');
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Remove private choices on refusal and reload the saved selection on conflict. */
  private async handleRefusal(response: Response): Promise<boolean>
  {
    if (response.status === 401 || response.status === 403) {
      this.clearPending();
      this.settingsValue.set(null);
      this.assistantsValue.set([]);
      this.allowedValue.set([]);
      this.messageValue.set('Access changed. Refresh My tools after signing in again.');
      return true;
    }
    if (response.status === 409) {
      this.clearPending();
      await this.load();
      this.changed();
      this.messageValue.set('Your choice changed elsewhere. Review the current list before changing it.');
      return true;
    }
    if (response.status === 400 || response.status === 413) {
      this.clearPending();
      await this.load();
      this.messageValue.set('This change was refused. Review your choices before trying again.');
      return true;
    }
    return false;
  }

  /** Check the original reference before reloading the confirmed choices. */
  async checkStatus(): Promise<void>
  {
    const changeRef = this.pending();
    if (!changeRef || this.busy()) {
      return;
    }
    this.busyValue.set(true);
    try {
      const url = `${this.baseUrl()}/selection/changes/${changeRef}`;
      const result = await this.get(url, keyAssistantReceiptSchema);
      const receipt = _checkedReply(result);
      if (receipt.changeRef !== changeRef) {
        throw new AssistantChoicesFailure(ChoiceFailure.Receipt);
      }
      this.clearPending();
      await this.load();
    } catch (error) {
      reportFailure(error instanceof Error ? error : undefined, ToolRequest.CheckResult);
      this.messageValue.set('Still unknown. Check the original change again later.');
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Release the saved reference when the outcome permits another choice. */
  private clearPending(): void
  {
    this.pendingValue.set(null);
    sessionStorage.removeItem(this.storageKey());
  }
}
