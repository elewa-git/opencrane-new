/** @file Match browser addresses and access decisions to organisation menu entries. */

import type { OverviewReply } from '@opencrane/protocol-organisation-overview/types';
import { isOwnerOrAdmin } from '../../../src/app/core/organisation-menu';
import { OrganisationPage } from './organisation-pages.types';

/** Use the same address in the menu and in links from invitation tasks. */
export const peopleAddress = '/org/people';

/** Select the organisation shell for the root page and every address below it. */
export const organisationRoot = '/org';

/** Keep ownership settings inside the People menu. */
export const ownerAddress = '/org/people/owners';

/** Distinguish the installation screen from an existing integration. */
export const newIntegrationAddress = '/org/integrations/new';

/** Keep links in the order shown by both the sidebar and the phone menu. */
export const organisationPages = [
  { id: OrganisationPage.Overview, label: 'Overview', href: '/org/overview' },
  { id: OrganisationPage.People, label: 'People & groups', href: peopleAddress },
  { id: OrganisationPage.Models, label: 'Models & providers', href: '/org/models' },
  { id: OrganisationPage.Spending, label: 'Spending', href: '/org/spending' },
  { id: OrganisationPage.Integrations, label: 'Integrations', href: '/org/integrations' },
  { id: OrganisationPage.Routines, label: 'Routines', href: '/org/routines' },
  { id: OrganisationPage.History, label: 'Change history', href: '/org/history' },
] as const;

/** Select the specific read permission required for an organisation link. */
const ReadFlag = {
  /** Check whether the member may open the organisation page. */
  Read: 'read',
  /** Check whether the member may read their own routines. */
  Own: 'readOwn',
} as const;

/** Pair each server capability with its own link and permission. */
const capabilityPages = [
  { name: 'people', page: OrganisationPage.People, field: ReadFlag.Read },
  { name: 'providers', page: OrganisationPage.Models, field: ReadFlag.Read },
  { name: 'spending', page: OrganisationPage.Spending, field: ReadFlag.Read },
  { name: 'integrations', page: OrganisationPage.Integrations, field: ReadFlag.Read },
  { name: 'routines', page: OrganisationPage.Routines, field: ReadFlag.Own },
  { name: 'changeHistory', page: OrganisationPage.History, field: ReadFlag.Read },
] as const;

/** Only capabilities explicitly listed for this viewer can grant a menu link. */
function _mayOpen(
  permissions: NonNullable<OverviewReply['capabilities']>, entry: typeof capabilityPages[number],
): boolean
{
  if (!Object.prototype.propertyIsEnumerable.call(permissions, entry.name))
    return false;
  if (entry.field === ReadFlag.Own)
    return permissions[entry.name]?.readOwn === true;
  return permissions[entry.name]?.read === true;
}

/** Show authorised pages in menu order, keeping the overview for administrators. */
export function permittedOrganisationPages(
  viewer: OverviewReply['viewer'], capabilities: OverviewReply['capabilities'],
): OrganisationPage[]
{
  if (!isOwnerOrAdmin(viewer?.role))
    return [];
  if (capabilities === null)
    return [OrganisationPage.Overview];

  const permitted: OrganisationPage[] = [OrganisationPage.Overview];
  for (const entry of capabilityPages)
  {
    if (_mayOpen(capabilities, entry))
      permitted.push(entry.page);
  }
  return permitted;
}

const peopleGroupPath = /^\/org\/people\/groups\/([\w-]{1,200})$/u;
const peopleMemberPath = /^\/org\/people\/members\/([\w-]{1,200})$/u;

/** Match a single member address after removing trailing slashes. */
export function peopleMemberId(pathname: string): string | undefined
{
  return peopleMemberPath.exec(normalisePathname(pathname))?.[1];
}

const explanationPath = /^\/org\/integrations\/([^/]*)\/access\/explanation$/u;

/** Identify the server named by an access explanation link. */
export function toolExplanationServerId(pathname: string): string | undefined
{
  return explanationPath.exec(normalisePathname(pathname))?.[1];
}

/** Match a group page without also matching its assistant setup page. */
export function peopleGroupId(pathname: string): string | undefined
{
  return peopleGroupPath.exec(normalisePathname(pathname))?.[1];
}

/** Keep assistant creation inside the group named in the address. */
export function assistantCreateGroupId(pathname: string): string | undefined
{
  const match = /^\/org\/people\/groups\/([\w-]{1,200})\/assistants\/new$/u
    .exec(normalisePathname(pathname));
  return match?.[1];
}

/** Map nested organisation addresses to the menu item that should remain selected. */
export function organisationPage(pathname: string): OrganisationPage | undefined
{
  pathname = normalisePathname(pathname);
  if (pathname === organisationRoot) {
    return OrganisationPage.Overview;
  }
  for (const page of organisationPages) {
    if (pathname === page.href) {
      return page.id;
    }
  }
  if (pathname === peopleAddress || pathname === ownerAddress ||
      peopleGroupId(pathname) !== undefined || peopleMemberId(pathname) !== undefined ||
      assistantCreateGroupId(pathname) !== undefined)
      {
    return OrganisationPage.People;
  }
  if (pathname === newIntegrationAddress) {
    return OrganisationPage.Integrations;
  }
  if (toolExplanationServerId(pathname) !== undefined) {
    return OrganisationPage.Integrations;
  }
  if (/^\/org\/integrations\/[\w-]+\/(?:tools|changes)$/u.test(pathname)) {
    return OrganisationPage.Integrations;
  }
  if (/^\/org\/integrations\/[\w-]+$/u.test(pathname)) {
    return OrganisationPage.Integrations;
  }
  return undefined;
}

/** Keep an address made of slashes at the visible root of the site. */
const siteRoot = '/';

/** Treat trailing slashes alike while keeping the root address intact. */
export function normalisePathname(pathname: string): string
{
  return pathname.replace(/\/+$/u, '') || siteRoot;
}

/** Use the same name in the phone header and the desktop menu. */
export function organisationPageLabel(pageId: OrganisationPage | undefined): string | undefined
{
  for (const page of organisationPages) {
    if (page.id === pageId) {
      return page.label;
    }
  }
  return undefined;
}
