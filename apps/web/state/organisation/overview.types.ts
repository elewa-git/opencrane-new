import type { OrganisationPage } from '../navigation/organisation-pages';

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
