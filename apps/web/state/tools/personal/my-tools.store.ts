/** @file Load the member’s apps, filter the list and open a connection requested from chat. */

import { computed, signal, type Signal } from '@angular/core';
import { myToolsSchema } from '@opencrane/protocol-tools-personal';
import type { MyTool } from '@opencrane/protocol-tools-personal/types';
import { appMatches, featuredApps } from '../register/featured-apps';
import { ToolListState } from './my-tools.types';

/** Keep the current member's tool search and open panels with the catalogue for this visit. */
export class MyToolsStore
{
  /** Prefer a tool named by a link from chat. */
  private readonly serverId: Signal<string>;
  /** Cancel an older list read before refreshing or leaving the page. */
  private request?: AbortController;
  /** Keep the last checked catalogue until a refresh replaces it or access ends. */
  private readonly toolsValue = signal<MyTool[]>([]);
  /** Keep each search local to this catalogue visit. */
  private readonly searchValue = signal('');
  /** Record which permissions the member has opened. */
  private readonly permissionsValue = signal(new Set<string>());
  /** Distinguish a failed read from a refusal that clears the list. */
  private readonly loadStateValue = signal<ToolListState>(ToolListState.Loading);
  /** Start with the app named in the link from chat. */
  private readonly activeServerIdValue = signal('');

  /** Let the page show the last known results after a failed refresh. */
  readonly tools = this.toolsValue.asReadonly();
  /** Use the same filter in the search field and the shortcuts. */
  readonly search = this.searchValue.asReadonly();
  /** Avoid fetching permission details before a panel opens. */
  readonly permissions = this.permissionsValue.asReadonly();
  /** Choose which catalogue message the page can display. */
  readonly loadState = this.loadStateValue.asReadonly();
  /** Keep at most one account panel open at a time. */
  readonly activeServerId = this.activeServerIdValue.asReadonly();

  /** Show an uncertain sign-in separately from the saved status of each tool. */
  readonly signInUnconfirmed =
    new URLSearchParams(globalThis.location.search).get('signIn') === 'unconfirmed';
  /** Show the same popular apps even when a member needs to request one. */
  readonly shortcuts = computed(this.appShortcuts.bind(this));
  /** Keep the requested app first among matching tools. */
  readonly matches = computed(this.findTools.bind(this));

  /** Follow the requested tool without copying a later input into the open panel. */
  constructor(serverId: Signal<string>)
  {
    this.serverId = serverId;
  }

  /** Use the initial chat link before loading the available tools. */
  start(): void
  {
    this.activeServerIdValue.set(this.serverId());
    this.refresh();
  }

  /** Cancel the catalogue request on navigation. */
  close(): void
  {
    this.request?.abort();
  }

  /** Request new results while keeping the existing list visible. */
  refresh(): void
  {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    void this.load(request.signal);
  }

  /** Warn when a link from chat names a tool missing from the member’s current list. */
  missingApp(): boolean
  {
    const requested = this.serverId();
    if (!requested)
    {
      return false;
    }
    for (const tool of this.tools()) {
      if (tool.serverId === requested)
      {
        return false;
      }
    }
    return true;
  }

  /** Update shortcut availability as the member’s visible tools change. */
  private appShortcuts()
  {
    return featuredApps(this.tools());
  }

  /** Filter the loaded catalogue without issuing another request. */
  searchChanged(value: string): void
  {
    this.searchValue.set(value);
  }

  /** Keep a tool requested from chat first when it matches the current search. */
  private findTools(): MyTool[]
  {
    const query = this.search();
    const requested = this.serverId();
    const matches: MyTool[] = [];
    for (const tool of this.tools()) {
      if (!appMatches(tool.name, query))
      {
        continue;
      }
      if (tool.serverId === requested)
      {
        matches.unshift(tool);
      }
      else
      {
        matches.push(tool);
      }
    }
    return matches;
  }

  /** Remember which permission panels have been opened so each can load on first use. */
  showPermissions(serverId: string, open: boolean): void
  {
    if (!open || this.permissions().has(serverId))
    {
      return;
    }
    this.permissionsValue.set(new Set(this.permissions()).add(serverId));
  }

  /** Keep at most one account panel open at a time. */
  toggleConnection(serverId: string): void
  {
    if (this.activeServerId() === serverId)
    {
      this.activeServerIdValue.set('');
    } else {
      this.activeServerIdValue.set(serverId);
    }
  }

  /** Clear private tools on refusal and keep dated rows on an ordinary failure. */
  private async load(signal: AbortSignal): Promise<void>
  {
    try {
      const reply = await fetch('/api/my/tools', { cache: 'no-store', signal });
      if (signal.aborted)
      {
        return;
      }
      if (reply.status === 401 || reply.status === 403)
      {
        this.toolsValue.set([]);
        this.activeServerIdValue.set('');
        this.loadStateValue.set(ToolListState.Access);
        return;
      }
      if (!reply.ok)
      {
        throw new Error('Tool list unavailable');
      }
      const { rows } = myToolsSchema.parse(await reply.json());
      if (signal.aborted)
      {
        return;
      }
      this.toolsValue.set(rows);
      this.loadStateValue.set(ToolListState.Ready);
    } catch (error) {
      if (signal.aborted)
      {
        return;
      }
      const cause = error instanceof Error ? error.name : 'Unknown';
      console.warn('My tools could not load', { cause });
      this.loadStateValue.set(ToolListState.Failed);
    }
  }
}
