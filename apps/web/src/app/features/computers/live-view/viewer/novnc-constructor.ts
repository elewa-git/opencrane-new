/** @file Select the desktop viewer constructor supplied by the active browser build. */

import viewerModule from '@novnc/novnc/lib/rfb.js';

// The production build wraps the CommonJS default; development exposes the class directly.
/** Supply the same constructor for development and production. */
const viewer = typeof viewerModule === 'function' ? viewerModule : viewerModule.default;

export default viewer;
