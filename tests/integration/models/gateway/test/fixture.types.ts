/** @file Keep Gateway checks on the test installation and the processes started by its fixture. */

import type { fixture } from '@opencrane/models-runtime-fixture';

/** Use the original actor, event log and clock when checking replay. */
export type UsageFixture = Awaited<ReturnType<typeof fixture>>;
