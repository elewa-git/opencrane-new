import type { ProjectionProgress } from './projections.types';

/** The read has caught up with the saved change. */
const current = 'current';

/** Require confirmation from both content and access before proceeding with the change. */
export function bothProjectionsCurrent(projection: ProjectionProgress | undefined): boolean
{
  return projection?.content === current && projection.iam === current;
}
