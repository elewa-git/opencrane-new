import { budgets } from '@opencrane/models/accounting';
import { members, mcpCatalogue, computers, conversations, files, auditTrail,
  personalSettings, groups, providers, modelAccess, egressPolicy, connectionProfiles,
  childRequests, addonRequests, personalToolPermissions, routines, type Projection }
  from '@opencrane/projections';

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
