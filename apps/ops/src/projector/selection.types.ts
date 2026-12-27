/** @file Identify the requested read table and the resources needed to select it. */
import type { Logger } from '@opencrane/observability/service-logger.types';
import type { Projection } from '@opencrane/projections/models/projection';

import type { ProjectionMode } from './startup.types.ts';

/** Let the launcher supply settings and the budget owner's own projection. */
export interface ProjectionSelection
{
  /** Choose the main table to update from the event log. */
  readonly mode: ProjectionMode;
  /** Use the database projection that the budget owner supplies. */
  readonly budgets: Projection;
  /** Leave Memory disabled when the launcher has no directory for its keys. */
  readonly memoryDirectory: string | undefined;
  /** Report a missing Memory directory before the worker exits. */
  readonly logger: Pick<Logger, 'warn'>;
}
