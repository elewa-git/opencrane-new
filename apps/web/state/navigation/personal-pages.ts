import { recordIdSchema } from '@opencrane/protocol';
import { normalisePathname } from './organisation-pages';
import { PersonalSettingsPage } from './personal-pages.types';

export { PersonalSettingsPage };

/** Include the settings frame on unknown addresses below Account. */
export const accountAddress = '/account';

export const personalSettingsPages = [
  { id: PersonalSettingsPage.Account, label: 'Account', href: accountAddress },
  { id: PersonalSettingsPage.Preferences, label: 'Preferences', href: '/account/preferences' },
  { id: PersonalSettingsPage.Assistant, label: 'Assistant', href: '/account/assistant' },
  { id: PersonalSettingsPage.Tools, label: 'My tools', href: '/account/tools' },
] as const;

/** Match the current address to the personal menu after removing a trailing slash. */
export function personalSettingsPage(pathname: string): PersonalSettingsPage | undefined
{
  const normalisedPathname = normalisePathname(pathname);
  for (const page of personalSettingsPages)
  {
    if (page.href === normalisedPathname)
    {
      return page.id;
    }
  }
  return undefined;
}

/** Keep the page title in step with the label shown in the menu. */
export function personalSettingsPageLabel(pageId: PersonalSettingsPage | undefined): string
{
  for (const page of personalSettingsPages)
  {
    if (page.id === pageId)
    {
      return page.label;
    }
  }
  return 'Personal settings';
}

/** Accept a return conversation only for an unambiguous tools link with a matching server. */
export function toolsConversation(serverId?: string): string | undefined
{
  if (personalSettingsPage(location.pathname) !== PersonalSettingsPage.Tools)
    return;
  const params = new URLSearchParams(location.search);
  const servers = params.getAll('serverId');
  const chats = params.getAll('conversation');
  if (chats.length !== 1 || servers.length !== 1 || !recordIdSchema.safeParse(servers[0]).success)
  {
    return;
  }
  if (serverId !== undefined && servers[0] !== serverId)
    return;
  return recordIdSchema.safeParse(chats[0]).data;
}

/** Send the member back to the originating conversation when one is available. */
export function workspaceLink(conversation?: string): string
{
  return conversation ? '/workspace?conversation=' + encodeURIComponent(conversation) : '/workspace';
}
