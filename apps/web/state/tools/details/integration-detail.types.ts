/** @file Connect a tool review to its page for access checks and keyboard focus. */

/** Let the page remove protected content and restore focus after a failed read. */
export type IntegrationDetailEvents = {
  /** Pass the original access refusal to the containing page. */
  accessEnded: (response: Response) => void;
  /** Move focus to the notice that replaced protected details. */
  focusAccessHeading: () => void;
  /** Restore focus after the temporary retry control disappears. */
  focusHeaderRefresh: () => void;
};
