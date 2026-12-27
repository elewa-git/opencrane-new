/** @file Select the main table for a live Ops projector. */
import { auditTrail } from '@opencrane/projections-audit-history';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { delegations } from '@opencrane/projections-delegations';
import { files } from '@opencrane/projections-files';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { members } from '@opencrane/projections-people-members';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { routines } from '@opencrane/projections-routines';
import type { Projection } from '@opencrane/projections/models/projection';

import { WorkerMode } from '../worker/modes.ts';
import type { ProjectionSelection } from './selection.types.ts';

/** Find the requested table, leaving Memory unavailable when the key directory is missing. */
function workerProjection(selection: ProjectionSelection): Projection | undefined
{
  const { mode, budgets, logger } = selection;
  if (mode === WorkerMode.Memory) {
    const directory = selection.memoryDirectory;
    if (!directory) {
      logger.warn('Memory reads unavailable: MEMORY_KEY_DIRECTORY is not configured');
      return undefined;
    }
    const keys = memoryKeys(directory);
    const custody = { decrypt: keys.decrypt };
    return memoryProjection(custody);
  }
  const projections: Record<typeof mode, Projection> = {
    [WorkerMode.Files]: files,
    [WorkerMode.Audit]: auditTrail,
    [WorkerMode.Conversations]: conversations,
    [WorkerMode.Members]: members,
    [WorkerMode.Budgets]: budgets,
    [WorkerMode.Delegations]: delegations,
    [WorkerMode.Routines]: routines,
    [WorkerMode.Computers]: computers,
    [WorkerMode.Catalogue]: mcpCatalogue,
  };
  return projections[mode];
}

export { workerProjection };
