/** @file Check proposed group names and format membership and access labels. */

import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import type { Grant } from './groups/group-detail.types';

/** Explain where an administrator can manage this membership. */
export function sourceLabel(source: GroupRow['membershipSource']): string {
  if (source === 'local') return 'Local · managed in OpenCrane';
  return 'Supplied by your identity provider';
}

/** Use the singular form only for a group with one member. */
export function memberCountLabel(count: number): string {
  if (count === 1) return '1 member';
  return `${count} members`;
}

/** Use the singular form only for a single grant. */
export function grantCountLabel(count: number): string {
  if (count === 1) return '1 grant';
  return `${count} grants`;
}

/** Use familiar names in access reviews and preserve unknown resource types. */
export function grantResourceLabel(resourceType: string): string {
  if (resourceType === 'mcp_server') return 'integration';
  if (resourceType === 'model') return 'model';
  if (resourceType === 'assistant') return 'assistant';
  return resourceType;
}

/** List assistants that act for this group separately from resources it may use. */
export function sharedAssistantIds(grants: Grant[]): string[] {
  const assistants = grants.filter(isSharedAssistant);
  const assistantIds = assistants.map(resourceId);
  return assistantIds;
}

/** Identify grants that let an assistant act for the group. */
function isSharedAssistant(grant: Grant): boolean {
  return grant.relation === 'acts_for' && grant.resourceType === 'assistant';
}

/** Identify the granted resource when listing shared assistants. */
function resourceId(grant: Grant): string {
  return grant.resourceId;
}

/** Select permissions to use resources for the access summary. */
export function useGrants(grants: Grant[]): Grant[] {
  return grants.filter(isUseGrant);
}

/** Recognise a grant that lets group members use a resource. */
function isUseGrant(grant: Grant): boolean {
  return grant.relation === 'use';
}

/** Ignore case and surrounding spaces when checking the proposed group name. */
export function isDuplicateName(name: string, rows: GroupRow[]): boolean {
  const key = name.trim().toLocaleLowerCase('en-GB');
  for (const row of rows) {
    const existingName = row.name.trim().toLocaleLowerCase('en-GB');
    if (existingName === key) return true;
  }
  return false;
}

/** Give a new group a readable identifier with a random suffix to avoid clashes. */
export function newGroupId(name: string): string {
  const lowerName = name.toLowerCase();
  const hyphenatedName = lowerName.replace(/[^a-z0-9]+/gu, '-');
  const trimmedName = hyphenatedName.replace(/^-|-$/gu, '');
  const readableName = trimmedName.slice(0, 40);
  let idPrefix = readableName;
  if (!idPrefix) idPrefix = 'group';
  const randomUuid = crypto.randomUUID();
  const uuidWithoutHyphens = randomUuid.replaceAll('-', '');
  const shortUuid = uuidWithoutHyphens.slice(0, 8);
  return `${idPrefix}-${shortUuid}`;
}

/** Sort members by the names people see in the directory. */
export function compareByDisplayName(left: GroupRow['members'][number],
  right: GroupRow['members'][number]): number {
  return left.displayName.localeCompare(right.displayName, 'en-GB');
}

/** Show the time of the last check in UTC on a 24-hour clock. */
export function checkTimeLabel(checkedAt: string): string {
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
  };
  return new Date(checkedAt).toLocaleTimeString('en-GB', options);
}
