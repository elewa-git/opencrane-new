/** @file Share the live approval setup used by the browser and conversation history checks. */

import type { approvalFixture } from './approval-fixture.ts';

/** Keep the Server session, gateway and close operation for the same test installation. */
export type ApprovalFixture = Awaited<ReturnType<typeof approvalFixture>>;
