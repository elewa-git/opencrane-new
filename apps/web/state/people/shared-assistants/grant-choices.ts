/** @file Match the grants offered by a group to the current assistant draft. */

import type { SharedAssistantGrant } from '@opencrane/protocol-agents-shared/types';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { GrantRelation } from '../people.types';
import { GrantResource } from '../../access/resource.types';

/** Offer each active model and each group tool grant for use at most once. */
export function mapGroupGrants(
  grants: GroupRow['access']['grants'], modelIds: string[],
): SharedAssistantGrant[]
{
  const choices: SharedAssistantGrant[] = [];
  for (const resourceId of modelIds)
  {
    const model: SharedAssistantGrant = { resourceType: GrantResource.Model, resourceId };
    choices.push(model);
  }
  for (const grant of grants)
  {
    if (grant.relation !== GrantRelation.use)
      continue;
    if (grant.resourceType === GrantResource.ToolServer)
    {
      const server: SharedAssistantGrant = { resourceType: GrantResource.ToolServer, resourceId: grant.resourceId };
      choices.push(server);
    }
  }
  const uniqueChoices: SharedAssistantGrant[] = [];
  for (const grant of choices)
  {
    const matchesGrant = hasGrant.bind(null, grant);
    const alreadyIncluded = uniqueChoices.some(matchesGrant);
    if (alreadyIncluded)
      continue;
    uniqueChoices.push(grant);
  }
  return uniqueChoices;
}

/** Exclude the chosen permission without removing other resource types. */
export function isDifferentGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return !hasGrant(grant, candidate);
}

/** Check the kind and ID together when matching a permission. */
export function hasGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return grant.resourceType === candidate.resourceType && grant.resourceId === candidate.resourceId;
}

/** Keep a selected permission only while it remains an available choice. */
export function isGrantAvailable(choices: SharedAssistantGrant[], selected: SharedAssistantGrant): boolean
{
  const matchesGrant = hasGrant.bind(null, selected);
  return choices.some(matchesGrant);
}
