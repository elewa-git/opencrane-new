export const organisationPages = [
  { id: 'overview', label: 'Overview', href: '/org/overview' },
  { id: 'people', label: 'People & groups', href: '/org/people' },
  { id: 'models', label: 'Models & providers', href: '/org/models' },
  { id: 'spending', label: 'Spending', href: '/org/spending' },
  { id: 'integrations', label: 'Integrations', href: '/org/integrations' },
  { id: 'routines', label: 'Routines', href: '/org/routines' },
  { id: 'history', label: 'Change history', href: '/org/history' },
] as const;

export type OrganisationPage = typeof organisationPages[number]['id'];

const capabilityPages = [
  { name: 'people', page: 'people', field: 'read' },
  { name: 'providers', page: 'models', field: 'read' },
  { name: 'spending', page: 'spending', field: 'read' },
  { name: 'integrations', page: 'integrations', field: 'read' },
  { name: 'routines', page: 'routines', field: 'readOwn' },
  { name: 'changeHistory', page: 'history', field: 'read' },
] as const;

/** Accept only a true flag for the requested kind of access. */
function hasRead(capability: unknown, field: 'read' | 'readOwn' = 'read'): boolean {
  if (capability === null || typeof capability !== 'object') return false;
  if (field === 'read') return 'read' in capability && capability.read === true;
  return 'readOwn' in capability && capability.readOwn === true;
}

/** Read only the capabilities the server listed for this viewer. */
function capabilityValue(capabilities: object, name: string): unknown {
  for (const [key, value] of Object.entries(capabilities)) {
    if (key === name) return value;
  }
  return undefined;
}

/** Offer organisation navigation only to an owner or administrator. */
export function isOwnerOrAdmin(role: unknown): boolean {
  return role === 'owner' || role === 'admin';
}

/** Show authorised pages in menu order, keeping the overview for administrators. */
export function permittedOrganisationPages(viewer: unknown, capabilities: unknown): OrganisationPage[] {
  if (viewer === null || typeof viewer !== 'object' || !('role' in viewer)) return [];
  if (!isOwnerOrAdmin(viewer.role)) return [];
  if (capabilities === null || typeof capabilities !== 'object') return ['overview'];

  const permitted: OrganisationPage[] = ['overview'];
  for (const entry of capabilityPages) {
    const capability = capabilityValue(capabilities, entry.name);
    if (hasRead(capability, entry.field)) {
      permitted.push(entry.page);
    }
  }
  return permitted;
}
const peopleGroupPath = /^\/org\/people\/groups\/([\w-]{1,200})$/u;
const peopleMemberPath = /^\/org\/people\/members\/([\w-]{1,200})$/u;

/** Match a single member address after removing trailing slashes. */
export function peopleMemberId(pathname: string): string | undefined {
  return peopleMemberPath.exec(normalisePathname(pathname))?.[1];
}

const explanationPath = /^\/org\/integrations\/([^/]*)\/access\/explanation$/u;

/** Identify the server named by an access explanation link. */
export function toolExplanationServerId(pathname: string): string | undefined {
  return explanationPath.exec(normalisePathname(pathname))?.[1];
}

/** Match a group page without also matching its assistant setup page. */
export function peopleGroupId(pathname: string): string | undefined {
  return peopleGroupPath.exec(normalisePathname(pathname))?.[1];
}

/** Keep assistant creation inside the group named in the address. */
export function assistantCreateGroupId(pathname: string): string | undefined {
  const match = /^\/org\/people\/groups\/([\w-]{1,200})\/assistants\/new$/u
    .exec(normalisePathname(pathname));
  return match?.[1];
}

/** Map nested organisation addresses to the menu item that should remain selected. */
export function organisationPage(pathname: string): OrganisationPage | undefined {
  pathname = normalisePathname(pathname);
  if (pathname === '/org') {
    return 'overview';
  }
  for (const page of organisationPages) {
    if (pathname === page.href) {
      return page.id;
    }
  }
  if (pathname === '/org/people' || pathname === '/org/people/owners' ||
      peopleGroupId(pathname) !== undefined || peopleMemberId(pathname) !== undefined ||
      assistantCreateGroupId(pathname) !== undefined) {
    return 'people';
  }
  if (pathname === '/org/integrations/new') {
    return 'integrations';
  }
  if (toolExplanationServerId(pathname) !== undefined) {
    return 'integrations';
  }
  if (/^\/org\/integrations\/[\w-]+\/(?:tools|changes)$/u.test(pathname)) {
    return 'integrations';
  }
  if (/^\/org\/integrations\/[\w-]+$/u.test(pathname)) {
    return 'integrations';
  }
  return undefined;
}

/** Treat trailing slashes alike while keeping the root address intact. */
export function normalisePathname(pathname: string): string {
  return pathname.replace(/\/+$/u, '') || '/';
}

/** Use the same name in the phone header and the desktop menu. */
export function organisationPageLabel(pageId: OrganisationPage | undefined): string | undefined {
  for (const page of organisationPages) {
    if (page.id === pageId) {
      return page.label;
    }
  }
  return undefined;
}
