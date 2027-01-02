/** @file Configure validation before loading Angular and report any failure to start the website. */

import './csp';

import { _WatchStartup } from './bootstrap/startup-error';

// Set Zod before loading the app because the browser blocks generated functions.
const startup = import('./bootstrap/startup');
void _WatchStartup(startup);
