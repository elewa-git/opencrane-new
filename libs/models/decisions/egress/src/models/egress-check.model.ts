/** @file Describe the facts shared by the checks on one web connection. */
import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { approvalActivity } from '@opencrane/models-decisions-activity';

import type { egressHistory } from '../egress-history.ts';

/** Hold the turn's conversation and computer, with a check for later changes. */
export type Activity = Awaited<ReturnType<typeof approvalActivity>>;

/** Read the saved history of one member, assistant or team, up to its latest event. */
export type Read = ReturnType<typeof egressHistory>['read'];

/** Confirm that nobody's access changed since the check began. */
export type Fresh = Awaited<ReturnType<typeof authorityFence>>;
