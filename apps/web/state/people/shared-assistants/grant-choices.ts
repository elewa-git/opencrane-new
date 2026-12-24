/** @file Match the grants offered by a group to the current assistant draft. */

import type { SharedAssistantGrant } from '@opencrane/protocol-agents-shared/types';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';

/** Offer each active model and each group tool grant for use at most once. */
export function mapGroupGrants(grants: GroupRow['access']['grants'], modelIds: string[]): SharedAssistantGrant[]
{
  const choices: SharedAssistantGrant[] = [];
  for (const resourceId of modelIds)
  {
    choices.push({ resourceType: 'model', resourceId });
  }
  for (const grant of grants)
  {
    if (grant.relation !== 'use')
      continue;
    if (grant.resourceType === 'mcp_server')
    {
      choices.push({ resourceType: 'mcp_server', resourceId: grant.resourceId });
    }
  }
  const uniqueChoices: SharedAssistantGrant[] = [];
  for (const grant of choices)
  {
    const alreadyIncluded = uniqueChoices.some(hasGrant.bind(null, grant));
    if (alreadyIncluded)
      continue;
    uniqueChoices.push(grant);
  }
  return uniqueChoices;
}

/** Exclude the chosen permission without removing other resource types. */
export function isDifferentGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return grant.resourceType !== candidate.resourceType || grant.resourceId !== candidate.resourceId;
}

/** Check the kind and ID together when matching a permission. */
export function hasGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return grant.resourceType === candidate.resourceType && grant.resourceId === candidate.resourceId;
}

/** Keep a selected permission only while it remains an available choice. */
export function isGrantAvailable(choices: SharedAssistantGrant[], selected: SharedAssistantGrant): boolean
{
  return choices.some(hasGrant.bind(null, selected));
}
