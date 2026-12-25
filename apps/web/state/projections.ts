/** @file Decide whether a saved change has reached both content and permission checks. */

import { ProjectionState, type ProjectionProgress } from './projections.types';

/** The read has caught up with the saved change. */
const current = ProjectionState.current;

/** Require confirmation from both content and access before proceeding with the change. */
export function bothProjectionsCurrent(projection: ProjectionProgress | undefined): boolean
{
  return projection?.content === current && projection.iam === current;
}
