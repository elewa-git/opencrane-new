import { budgets } from '@opencrane/budgets-accounting';
import { members } from '@opencrane/projections-people-members';
import { mcpCatalogue } from '@opencrane/projections-tools-register';
import { computers } from '@opencrane/projections-computers';
import { conversations } from '@opencrane/projections-conversations-feed';
import { files } from '@opencrane/projections-files';
import { auditTrail } from '@opencrane/projections-audit-history';
import { personalSettings } from '@opencrane/projections-people-settings';
import { groups } from '@opencrane/projections-people-groups';
import { providers } from '@opencrane/projections-models-providers';
import { modelAccess } from '@opencrane/projections-models-access';
import { egressPolicy } from '@opencrane/projections-egress';
import { connectionProfiles } from '@opencrane/projections-connections-profiles';
import { childRequests } from '@opencrane/projections-conversations-children';
import { addonRequests } from '@opencrane/projections-tools-addons';
import { personalToolPermissions } from '@opencrane/projections-tools-permissions';
import { routines } from '@opencrane/projections-routines';
import type { Projection } from '@opencrane/projections/models/projection';

const pilotProjections: readonly Projection[] = [members, mcpCatalogue, computers,
  conversations, files, budgets, auditTrail, personalSettings, groups, providers,
  modelAccess, egressPolicy, connectionProfiles, childRequests, addonRequests,
  personalToolPermissions];

export function pilotProjectionsFor(providerMode = false): readonly Projection[] {
  return providerMode ? [...pilotProjections, routines] : pilotProjections;
}

function projectionName(projection: Projection) {
  return projection.name;
}

export function pilotProjectionNames(providerMode = false) {
  const selected = pilotProjectionsFor(providerMode);
  return selected.map(projectionName);
}

export function requiresRoutineProjection(checkpoints: Readonly<Record<string, number>>,
  providerMode = false): boolean {
  // Keep older stand-in backups readable when they do not contain routine read tables.
  return providerMode || Object.hasOwn(checkpoints, routines.name);
}
