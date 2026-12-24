/** @file Hold the workspace closed until the saved welcome step permits this address. */

import { signal, type Signal, type WritableSignal } from '@angular/core';
import type { Navigate } from '../../../src/app/core/navigate';
import { entryPaths, onboardingEntry, reportEntryFailure } from '../../onboarding/entry';
import { EntryKind, EntryPage } from '../../onboarding/entry.types';
import type { OrganisationPage } from '../organisation/organisation-pages.types';
import { WorkspaceEntry } from './workspace-entry.types';

/** Keep access to the current page separate from earlier navigation requests. */
export class AppPageStore
{
  private readonly navigate: Navigate;
  private readonly workspacePath: boolean;
  private readonly directChatPage: boolean;
  private readonly entryRequest = new AbortController();
  private readonly overviewAccessLostValue = signal(false);
  private readonly overviewPagesValue = signal<readonly OrganisationPage[]>([]);
  private readonly workspaceEntryValue: WritableSignal<WorkspaceEntry>;

  /** Hide links as soon as the overview or history request loses access. */
  readonly overviewAccessLost = this.overviewAccessLostValue.asReadonly();
  /** Only show destinations the current organisation overview allows. */
  readonly overviewPages = this.overviewPagesValue.asReadonly();
  /** Tell the page when it can show its content or offer a retry. */
  readonly workspaceEntry: Signal<WorkspaceEntry>;

  /** Keep the workspace closed until progress has been checked for this address. */
  constructor(navigate: Navigate, workspacePath: boolean, directChatPage: boolean)
  {
    this.navigate = navigate;
    this.workspacePath = workspacePath;
    this.directChatPage = directChatPage;
    const initial = workspacePath ? WorkspaceEntry.Checking : WorkspaceEntry.Open;
    this.workspaceEntryValue = signal<WorkspaceEntry>(initial);
    this.workspaceEntry = this.workspaceEntryValue.asReadonly();
  }

  /** Allow pages outside the workspace to open without a welcome request. */
  async start(): Promise<void>
  {
    if (this.workspacePath) {
      await this.checkWorkspaceEntry();
    }
  }

  /** Stop the request when navigation replaces this page. */
  close(): void
  {
    this.entryRequest.abort();
  }

  /** Show only the destinations reported for this organisation overview. */
  navigationReady(pages: readonly OrganisationPage[]): void
  {
    this.overviewPagesValue.set(pages);
  }

  /** Discard the list of destinations as soon as the overview loses access. */
  lostOverviewAccess(): void
  {
    this.overviewAccessLostValue.set(true);
    this.overviewPagesValue.set([]);
  }

  /** Hide organisation navigation if the history page reports a loss of access. */
  lostHistoryAccess(): void
  {
    this.overviewAccessLostValue.set(true);
  }

  /** Read the saved welcome step before opening a workspace page or returning to setup. */
  async checkWorkspaceEntry(): Promise<void>
  {
    this.workspaceEntryValue.set(WorkspaceEntry.Checking);
    const signal = this.entryRequest.signal;
    try {
      const entry = await onboardingEntry(signal);
      if (signal.aborted) {
        return;
      }
      if (entry.kind === EntryKind.Destination && entry.path !== entryPaths.workspace) {
        // Keep the colleague link usable while a model is missing after persona approval.
        if (entry.path !== entryPaths.welcome || !this.directChatPage) {
          this.navigate(entry.path);
          return;
        }
      }
      // Let each page handle sign-in and access refusals from its own requests.
      this.workspaceEntryValue.set(WorkspaceEntry.Open);
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      const failure = error instanceof Error || error instanceof DOMException ? error : undefined;
      reportEntryFailure(failure, EntryPage.Workspace);
      this.workspaceEntryValue.set(WorkspaceEntry.Failed);
    }
  }
}
