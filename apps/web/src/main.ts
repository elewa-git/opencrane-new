import './csp';

import { _WatchStartup } from './startup-error';

// Set Zod before loading the app because the browser blocks generated functions.
const startup = import('./startup');
void _WatchStartup(startup);
