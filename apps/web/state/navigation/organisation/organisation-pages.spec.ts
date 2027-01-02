import { overviewReplySchema } from '@opencrane/protocol-organisation-overview';
import { expect, it } from 'vitest';
import { assistantCreateGroupId, normalisePathname, organisationPage,
  organisationPageLabel, peopleMemberId, permittedOrganisationPages, toolExplanationServerId } from './organisation-pages';

function checkTrailingSlash(pathname: string): void {
  expect(organisationPage(`${pathname}/`)).toBe(organisationPage(pathname));
  expect(normalisePathname(`${pathname}/`)).toBe(pathname);
}

const destinations = [
  '/org', '/org/integrations', '/org/integrations/new',
  '/org/integrations/server/tools', '/org/spending', '/org/models', '/org/people',
  '/org/people/groups/sales-team',
  '/org/people/owners',
];
it.each(destinations)(
  'retains the destination with a trailing slash at %s', checkTrailingSlash,
);

it('keeps integration detail inside the Integrations destination', () => {
  expect(organisationPage('/org/integrations/odoo')).toBe('integrations');
  expect(organisationPage('/org/integrations/odoo/changes')).toBe('integrations');
  expect(organisationPage('/org/integrations/new')).toBe('integrations');
});

it('keeps the shared assistant create page inside People & groups', () => {
  expect(assistantCreateGroupId('/org/people/groups/sales-team/assistants/new'))
    .toBe('sales-team');
  expect(organisationPage('/org/people/groups/sales-team/assistants/new')).toBe('people');
  expect(assistantCreateGroupId('/org/people/groups/sales-team/assistants/other'))
    .toBeUndefined();
});

it('opens the owner screen inside People & groups', () => {
  expect(organisationPage('/org/people/owners')).toBe('people');
});

it('routes a safe member id inside People & groups', () => {
  expect(peopleMemberId('/org/people/members/alex-kim')).toBe('alex-kim');
  expect(organisationPage('/org/people/members/alex-kim')).toBe('people');
  expect(peopleMemberId('/org/people/members/alex%40example.test')).toBeUndefined();
});

it('routes only safe integration explanation ids', () => {
  expect(toolExplanationServerId('/org/integrations/odoo/access/explanation')).toBe('odoo');
  expect(organisationPage('/org/integrations/odoo/access/explanation')).toBe('integrations');
  expect(toolExplanationServerId('/org/integrations/' + 'x'.repeat(201) +
    '/access/explanation')).toBe('x'.repeat(201));
});

function checkNonNavigationPages(): void {
  expect(organisationPage('/org/states')).toBeUndefined();
  expect(organisationPage('/org/missing')).toBeUndefined();
  expect(organisationPage('/org/people/groups')).toBeUndefined();
  expect(organisationPage('/org/people/groups/' + 'x'.repeat(201))).toBeUndefined();
  expect(organisationPageLabel(undefined)).toBeUndefined();
  expect(normalisePathname('/')).toBe('/');
}

it('does not select an unrelated destination for the state specimen or unknown pages',
  checkNonNavigationPages);

/** Check only listed capabilities, and use the read flag the destination requires. */
function _checkMenuPermissions()
{
  const capabilities = {
    providers: { read: true },
    people: { read: 'true' },
    spending: { read: true },
    routines: { read: true, readOwn: false },
    changeHistory: { read: true },
  };
  const page = { rows: [], sources: [], next: null, capabilities, viewer: null };
  const checked = overviewReplySchema.parse(page);
  const owner = { role: 'owner' } as const;
  const admin = { role: 'admin' } as const;
  const pages = ['overview', 'models', 'spending', 'history'];
  expect(permittedOrganisationPages(owner, checked.capabilities)).toEqual(pages);
  expect(permittedOrganisationPages(admin, checked.capabilities)).toEqual(pages);
  expect(permittedOrganisationPages({ role: 'member' }, checked.capabilities)).toEqual([]);
  expect(permittedOrganisationPages(null, checked.capabilities)).toEqual([]);
  expect(permittedOrganisationPages(owner, null)).toEqual(['overview']);
  const own = { routines: { readOwn: true } };
  expect(permittedOrganisationPages(admin, own)).toEqual(['overview', 'routines']);
  class InheritedPermissions
  {
    /** A server-supplied capability must be an own property of the current reply. */
    get providers()
    {
      return capabilities.providers;
    }
  }
  const inherited = new InheritedPermissions();
  expect(permittedOrganisationPages(owner, inherited)).toEqual(['overview']);
}

it('requires the correct role and the named read flag for each menu link', _checkMenuPermissions);
