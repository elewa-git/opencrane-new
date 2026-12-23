import type { Signal } from '@angular/core';

/** Keep the list and the selected evidence independent during a refresh. */
export type LoadState = 'loading' | 'ready' | 'unavailable' | 'access';

/** Connect one visit to the conversation input, the menu and the selected button. */
export interface AuditControls
{
  /** Use the member's action history when a conversation ID is present. */
  conversationId: Signal<string | undefined>;
  /** Remove the organisation menu once either read is refused. */
  accessLost(): void;
  /** Return focus only while the selected button is still available. */
  closed(restoreFocus: boolean): void;
}
