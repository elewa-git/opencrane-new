/** @file Show recent tool actions and check details for the selected conversation. */

import { computed, signal } from '@angular/core';
import { findToolRecord, hasHighlightedTool } from '../turns/chat-state';
import type { ToolActivityRecord, Turn } from '../turns/chat-state.types';
import { ReadState } from '../read-state.types';
import type { ActivitySession, NativeDetailState, ToolDetails } from './workspace.types';

/** Match an expanded activity within the selected conversation. */
function activityExpanded(openId: string, conversationId: string, activityId: string): boolean
{
  return openId === `${conversationId}:${activityId}`;
}

/** Toggle a single activity without reusing its id across conversations. */
function nextExpandedActivity(openId: string, conversationId: string,
  activityId: string): string
{
  const selectedId = `${conversationId}:${activityId}`;
  if (openId === selectedId)
    return '';
  return selectedId;
}

/** Collect the tool activity from each turn for the side panel. */
function turnTools(turn: Turn): ToolActivityRecord[]
{
  return turn.tools;
}

/** Follow one workspace's tool activity, including a request that was refused. */
export class ActivityPanelStore
{
  private readonly chat: ActivitySession;
  private readonly expanded = signal('');
  private readonly detailsValue = signal<ToolDetails | undefined>(undefined);
  private readonly detailStateValue = signal<NativeDetailState>(ReadState.Ready);
  private readonly highlighted = signal('');
  private generation = 0;

  /** List the latest tool actions first without changing transcript order. */
  readonly activity = computed(this.newestFirst.bind(this));
  /** Keep the selected action visible while checking its saved details. */
  readonly details = this.detailsValue.asReadonly();
  /** Allow another check when the full report could not be read. */
  readonly detailState = this.detailStateValue.asReadonly();

  /** Read from the session that already checks the member's access. */
  constructor(chat: ActivitySession)
  {
    this.chat = chat;
  }

  /** Keep the transcript in saved order while showing new actions first in the panel. */
  private newestFirst(): ToolActivityRecord[]
  {
    const tools = this.chat.turns().flatMap(turnTools);
    return tools.reverse();
  }

  /** Check whether this tool's preview is open in the selected conversation. */
  isExpanded(id: string): boolean
  {
    return activityExpanded(this.expanded(), this.chat.selected(), id);
  }

  /** Expand just the requested preview, or collapse it on a second click. */
  toggle(id: string): void
  {
    const next = nextExpandedActivity(this.expanded(), this.chat.selected(), id);
    this.expanded.set(next);
  }

  /** Mark the transcript action reached from the panel. */
  highlight(id: string): void
  {
    this.highlighted.set(id);
  }

  /** Remove the highlight when the person leaves the tool. */
  clearHighlight(): void
  {
    this.highlighted.set('');
  }

  /** Identify the message containing the highlighted action. */
  isHighlighted(tools: ToolActivityRecord[]): boolean
  {
    return hasHighlightedTool(tools, this.highlighted());
  }

  /** Refresh the saved details for the native request selected in the transcript. */
  open(record: ToolActivityRecord): void
  {
    const generation = ++this.generation;
    this.detailsValue.set({ record });
    this.detailStateValue.set(ReadState.Loading);
    void this.refreshDetails(record.id, generation);
  }

  /** Invalidate pending reads, including a previous opening of this same request. */
  close(): void
  {
    this.generation += 1;
    this.detailsValue.set(undefined);
    this.detailStateValue.set(ReadState.Ready);
  }

  /** Discard the saved summary and row highlight when the member loses access. */
  clearAccess(): void
  {
    this.detailsValue.set(undefined);
    this.detailStateValue.set(ReadState.Ready);
    this.clearHighlight();
  }

  /** Keep a late result out of a different conversation or a reopened drawer. */
  private async refreshDetails(recordId: string, generation: number): Promise<void>
  {
    const conversationId = this.chat.selected();
    const refreshed = await this.chat.refresh();
    if (generation !== this.generation)
      return;
    if (this.chat.denied() || this.chat.selected() !== conversationId)
      return;
    if (this.detailsValue()?.record.id !== recordId)
      return;
    this.detailStateValue.set(refreshed ? ReadState.Ready : ReadState.Failed);
  }

  /** Follow changes in the transcript. Tell the host if the request disappeared. */
  requestDisappeared(): boolean
  {
    const details = this.detailsValue();
    if (!details)
      return false;
    const currentRecord = findToolRecord(this.activity(), details.record.id);
    if (currentRecord === details.record)
      return false;
    if (currentRecord)
    {
      this.detailsValue.set({ record: currentRecord });
      return false;
    }
    this.detailsValue.set(undefined);
    return true;
  }
}
