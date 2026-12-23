import './csp';

import { _ReportStartupError } from './startup-error';

// Set Zod before loading the app because the browser blocks generated functions.
const startup = import('./startup');
startup.catch(_ReportStartupError);
