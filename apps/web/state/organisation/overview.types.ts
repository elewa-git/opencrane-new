/** @file Describe the overview's states and how it talks to the page around it. */
import type { OrganisationPage } from '../navigation/organisation/organisation-pages.types';

/** Choose the overview shown to the member during this visit. */
export const OverviewState = {
  /** Wait for the first checked page. */
  Loading: 'loading',
  /** Show the most recent successful read. */
  Ready: 'ready',
  /** Keep the last page after a failed refresh and offer another attempt. */
  Stale: 'stale',
  /** Clear protected rows and destinations once access ends. */
  Access: 'access',
} as const;

/** Distinguish browser progress from the priority of an individual task. */
export type OverviewState = typeof OverviewState[keyof typeof OverviewState];

/** Let the task store tell the surrounding page about menu access and keyboard focus. */
export interface OverviewControls {
  /** Ask the frame to remove protected destinations when the server refuses a read. */
  accessLost(): void;
  /** Supply only the pages permitted by the latest reply. */
  navigationReady(pages: readonly OrganisationPage[]): void;
  /** Check whether a replacement button will need to receive focus. */
  refreshHadFocus(): boolean;
  /** Move focus back to Refresh once the notice is visible. */
  focusStaleRefresh(this: void): void;
}
