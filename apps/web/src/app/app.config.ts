/** @file Register application-wide providers when Angular starts the website. */

import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';

/** Forward unhandled browser errors to Angular while signals drive screen updates. */
export const appConfig: ApplicationConfig = {
  providers: [provideBrowserGlobalErrorListeners()],
};
