/** @file Give components one way to leave the current page, which tests can replace. */
import { InjectionToken } from '@angular/core';

/** Load another address as a full page. */
export type Navigate = (url: string) => void;

/** Inject this to send the browser to sign-in or another page. Tests provide a stand-in. */
export const NAVIGATE = new InjectionToken<Navigate>('NAVIGATE', {
  factory: () => (url: string) => window.location.assign(url),
});

/** Open another page of the app without reloading the browser. */
export function navigateInApp(url: string): void {
  history.pushState(null, '', url);
  // Notify Angular to recreate the page because pushState does not emit popstate.
  window.dispatchEvent(new PopStateEvent('popstate'));
}
